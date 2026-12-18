const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const express = require('express');

const RECORDING_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VIEWER_ID_PATTERN = RECORDING_ID_PATTERN;

function createRecordingService(options = {}) {
  const directory = options.directory || path.resolve(__dirname, '../../storage/recordings');
  const metadataPath = path.join(directory, 'index.json');
  const configuredLimit = (name, fallback) => {
    const value = Number.parseInt(process.env[name] || '', 10);
    return Number.isSafeInteger(value) && value > 0 ? value : fallback;
  };
  const maxBytes = configuredLimit('HOMECAM_MAX_RECORDING_BYTES', 2 * 1024 ** 3);
  const maxChunkBytes = Math.min(configuredLimit('HOMECAM_MAX_CHUNK_BYTES', 16 * 1024 ** 2), maxBytes);
  const recordings = new Map();
  let indexQueue = Promise.resolve();

  async function saveIndex() {
    const operation = indexQueue.then(async () => {
      const temporaryPath = `${metadataPath}.tmp`;
      const values = [...recordings.values()].map((recording) => ({
        recordingId: recording.recordingId,
        cameraId: recording.cameraId,
        fileName: recording.fileName,
        filePath: path.join('storage', 'recordings', recording.fileName),
        mimeType: recording.mimeType,
        fileSize: recording.fileSize,
        startTime: recording.startTime,
        endTime: recording.endTime,
        duration: recording.duration,
        status: recording.status,
      }));
      await fs.writeFile(temporaryPath, JSON.stringify(values, null, 2), { mode: 0o600 });
      await fs.rename(temporaryPath, metadataPath);
    });
    indexQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  async function initialize() {
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    try {
      const values = JSON.parse(await fs.readFile(metadataPath, 'utf8'));
      if (!Array.isArray(values)) throw new Error('녹화 인덱스 형식이 올바르지 않습니다.');
      for (const item of values) {
        if (!RECORDING_ID_PATTERN.test(item.recordingId) ||
            typeof item.fileName !== 'string' || path.basename(item.fileName) !== item.fileName) {
          continue;
        }
        if (item.status === 'completed' || item.status === 'recording' || item.status === 'incomplete') {
          try {
            const isCompleted = item.status === 'completed';
            const storedName = isCompleted ? item.fileName : `${item.fileName}.part`;
            const stat = await fs.stat(path.join(directory, storedName));
            if (stat.isFile()) {
              const recoveredAt = new Date().toISOString();
              const wasInterrupted = item.status === 'recording';
              const recording = {
                ...item,
                status: isCompleted ? 'completed' : 'incomplete',
                endTime: isCompleted ? item.endTime : item.endTime || (wasInterrupted ? recoveredAt : null),
                duration: isCompleted ? item.duration : item.duration ||
                  (wasInterrupted ? Math.max(0, (Date.parse(recoveredAt) - Date.parse(item.startTime)) / 1000) : 0),
                fileSize: stat.size,
                writeQueue: Promise.resolve(),
              };
              recordings.set(item.recordingId, recording);
            }
          } catch (error) {
            if (error.code !== 'ENOENT') throw error;
          }
        }
      }
      if (values.some((item) => item.status === 'recording')) await saveIndex();
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  function publicRecording(recording) {
    const {
      recordingId,
      cameraId,
      viewerId,
      fileName,
      mimeType,
      fileSize,
      startTime,
      endTime,
      duration,
      status,
    } = recording;
    return { recordingId, cameraId, viewerId, fileName, mimeType, fileSize, startTime, endTime, duration, status };
  }

  function get(recordingId) {
    if (typeof recordingId !== 'string' || !RECORDING_ID_PATTERN.test(recordingId)) return null;
    return recordings.get(recordingId) || null;
  }

  function queueRecording(recording, operation) {
    const result = recording.writeQueue.then(operation);
    recording.writeQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  async function markIncomplete(recording) {
    return queueRecording(recording, async () => {
      if (recording.status !== 'recording') return false;
      recording.status = 'incomplete';
      recording.endTime = new Date().toISOString();
      recording.duration = Math.max(0, (Date.parse(recording.endTime) - Date.parse(recording.startTime)) / 1000);
      await saveIndex();
      return true;
    });
  }

  function registerRoutes(app) {
    app.get('/api/recordings', (_request, response) => {
      const items = [...recordings.values()]
        .filter((recording) => recording.status === 'completed' || recording.status === 'incomplete')
        .sort((left, right) => right.startTime.localeCompare(left.startTime))
        .map(publicRecording);
      response.json({ recordings: items });
    });

    app.get('/api/recordings/:id', (request, response) => {
      const recording = get(request.params.id);
      if (!recording || !['completed', 'incomplete'].includes(recording.status)) {
        response.status(404).json({ error: '녹화를 찾을 수 없습니다.' });
        return;
      }
      response.json(publicRecording(recording));
    });

    app.get('/api/recordings/:id/play', async (request, response, next) => {
      const recording = get(request.params.id);
      if (!recording || recording.status !== 'completed') {
        response.status(404).json({ error: '녹화를 찾을 수 없습니다.' });
        return;
      }
      try {
        const stat = await fs.stat(path.join(directory, recording.fileName));
        if (!stat.isFile()) {
          response.status(404).json({ error: '녹화 파일을 찾을 수 없습니다.' });
          return;
        }
        response.type(recording.mimeType);
        response.setHeader('Accept-Ranges', 'bytes');
        response.setHeader('Cache-Control', 'private, no-store');
        response.sendFile(recording.fileName, { root: directory, dotfiles: 'deny' }, (error) => {
          if (error && !response.headersSent) next(error);
          else if (error) response.destroy(error);
        });
      } catch (error) {
        if (error.code === 'ENOENT') {
          response.status(404).json({ error: '녹화 파일을 찾을 수 없습니다.' });
          return;
        }
        next(error);
      }
    });

    app.post('/api/recordings', express.json({ limit: '8kb' }), async (request, response, next) => {
      try {
        const { cameraId, mimeType } = request.body || {};
        const { viewerId } = request.body || {};
        const baseMimeType = typeof mimeType === 'string' ? mimeType.split(';', 1)[0].trim().toLowerCase() : '';
        const extension = baseMimeType === 'video/mp4' ? 'mp4' :
          baseMimeType === 'video/webm' ? 'webm' : null;
        if (typeof cameraId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(cameraId) ||
            typeof viewerId !== 'string' || !VIEWER_ID_PATTERN.test(viewerId) || !extension) {
          response.status(400).json({ error: 'cameraId, viewerId 또는 지원하지 않는 녹화 MIME 타입입니다.' });
          return;
        }
        const recordingId = crypto.randomUUID();
        const startDate = new Date();
        const stamp = startDate.toISOString().replace(/[:.]/g, '-');
        const fileName = `${stamp}_${recordingId}.${extension}`;
        const recording = {
          recordingId,
          cameraId,
          viewerId,
          fileName,
          filePath: path.join('storage', 'recordings', fileName),
          mimeType: mimeType.toLowerCase(),
          fileSize: 0,
          startTime: startDate.toISOString(),
          endTime: null,
          duration: 0,
          status: 'recording',
          nextChunk: 0,
          chunkHashes: new Map(),
          writeQueue: Promise.resolve(),
        };
        await fs.writeFile(path.join(directory, `${fileName}.part`), Buffer.alloc(0), { flag: 'wx', mode: 0o600 });
        recordings.set(recordingId, recording);
        response.status(201).json({
          recordingId,
          status: recording.status,
          chunkSizeLimit: maxChunkBytes,
          viewerId: recording.viewerId,
        });
      } catch (error) {
        next(error);
      }
    });

    app.post(
      '/api/recordings/:id/chunk',
      express.raw({ type: 'application/octet-stream', limit: maxChunkBytes }),
      async (request, response, next) => {
        const recording = get(request.params.id);
        if (!recording || recording.status !== 'recording') {
          response.status(404).json({ error: '진행 중인 녹화를 찾을 수 없습니다.' });
          return;
        }
        if (request.get('X-HomeCam-Viewer-Id') !== recording.viewerId) {
          response.status(403).json({ error: '이 녹화 세션의 viewer가 아닙니다.' });
          return;
        }
        if (!Buffer.isBuffer(request.body) || request.body.length === 0) {
          response.status(400).json({ error: '비어 있거나 잘못된 녹화 청크입니다.' });
          return;
        }
        const index = Number(request.query.index);
        if (!Number.isSafeInteger(index) || index < 0) {
          response.status(400).json({ error: '청크 순번이 올바르지 않습니다.' });
          return;
        }
        const chunk = request.body;
        const hash = crypto.createHash('sha256').update(chunk).digest('hex');
        try {
          const result = await queueRecording(recording, async () => {
            if (recording.status !== 'recording') {
              return { status: 409, body: { error: '녹화가 더 이상 진행 중이 아닙니다.' } };
            }
            if (index < recording.nextChunk) {
              return recording.chunkHashes.get(index) === hash
                ? { status: 200, body: { accepted: true, duplicate: true, fileSize: recording.fileSize } }
                : { status: 409, body: { error: '이미 저장된 청크 내용이 일치하지 않습니다.' } };
            }
            if (index !== recording.nextChunk) {
              return {
                status: 409,
                body: { error: '청크 순서가 올바르지 않습니다.', expectedIndex: recording.nextChunk },
              };
            }
            if (recording.fileSize + chunk.length > maxBytes) {
              return { status: 413, body: { error: '녹화 파일 크기 제한을 초과했습니다.' } };
            }
            await fs.appendFile(path.join(directory, `${recording.fileName}.part`), chunk);
            recording.chunkHashes.set(index, hash);
            recording.nextChunk += 1;
            recording.fileSize += chunk.length;
            return { status: 200, body: { accepted: true, duplicate: false, fileSize: recording.fileSize } };
          });
          response.status(result.status).json(result.body);
        } catch (error) {
          next(error);
        }
      },
    );

    app.post('/api/recordings/:id/complete', express.json({ limit: '8kb' }), async (request, response, next) => {
      const recording = get(request.params.id);
      if (!recording || recording.status !== 'recording') {
        response.status(404).json({ error: '진행 중인 녹화를 찾을 수 없습니다.' });
        return;
      }
      if (request.body?.viewerId !== recording.viewerId) {
        response.status(403).json({ error: '이 녹화 세션의 viewer가 아닙니다.' });
        return;
      }
      try {
        const duration = Number(request.body?.duration);
        if (!Number.isFinite(duration) || duration < 0 || duration > 24 * 60 * 60) {
          response.status(400).json({ error: '녹화 시간이 올바르지 않습니다.' });
          return;
        }
        const completed = await queueRecording(recording, async () => {
          if (recording.status !== 'recording') return false;
          const temporaryPath = path.join(directory, `${recording.fileName}.part`);
          const finalPath = path.join(directory, recording.fileName);
          await fs.rename(temporaryPath, finalPath);
          recording.endTime = new Date().toISOString();
          recording.duration = duration;
          recording.status = 'completed';
          await saveIndex();
          return true;
        });
        if (!completed) {
          response.status(409).json({ error: '녹화가 이미 중단되었거나 완료되었습니다.' });
          return;
        }
        response.json(publicRecording(recording));
      } catch (error) {
        next(error);
      }
    });

    app.post('/api/recordings/:id/interrupt', express.json({ limit: '8kb' }), async (request, response) => {
      const recording = get(request.params.id);
      if (!recording) {
        response.status(404).json({ error: '녹화를 찾을 수 없습니다.' });
        return;
      }
      if (request.body?.viewerId !== recording.viewerId) {
        response.status(403).json({ error: '이 녹화 세션의 viewer가 아닙니다.' });
        return;
      }
      try {
        await markIncomplete(recording);
        response.json(publicRecording(recording));
      } catch (error) {
        console.error(`녹화 중단 상태를 저장하지 못했습니다: ${error.message}`);
        response.status(500).json({ error: '녹화 중단 상태를 저장하지 못했습니다.' });
      }
    });
  }

  async function markViewerDisconnected(viewerId) {
    const pending = [...recordings.values()]
      .filter((recording) => recording.viewerId === viewerId && recording.status === 'recording')
      .map((recording) => markIncomplete(recording));
    await Promise.all(pending);
  }

  return { initialize, registerRoutes, markViewerDisconnected };
}

module.exports = { createRecordingService };
