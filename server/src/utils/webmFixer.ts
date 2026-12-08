/**
 * Pure-JS WebM (EBML/Matroska) inspector & duration/Cues fixer.
 * MediaRecorder WebM outputs often omit Info.Duration and Segment.Cues,
 * causing browsers to report Infinity duration and fail seeking.
 */

export interface WebmInspection {
  isValidWebm: boolean;
  hasEBML: boolean;
  hasSegment: boolean;
  hasInfo: boolean;
  hasTracks: boolean;
  hasCues: boolean;
  hasDuration: boolean;
  clusterCount: number;
  durationMs: number | null;
}

function readVintLength(firstByte: number): number {
  if (firstByte === 0) return 0;
  let mask = 0x80;
  for (let len = 1; len <= 8; len++) {
    if ((firstByte & mask) !== 0) return len;
    mask >>= 1;
  }
  return 0;
}

function readElementId(buf: Buffer, offset: number): { id: number; bytes: Buffer; length: number } | null {
  if (offset >= buf.length) return null;
  const len = readVintLength(buf[offset]);
  if (len === 0 || len > 4 || offset + len > buf.length) return null;
  let id = 0;
  for (let i = 0; i < len; i++) {
    id = id * 256 + buf[offset + i];
  }
  return { id, bytes: buf.subarray(offset, offset + len), length: len };
}

function readDataSize(buf: Buffer, offset: number): { size: number; unknown: boolean; length: number } | null {
  if (offset >= buf.length) return null;
  const len = readVintLength(buf[offset]);
  if (len === 0 || offset + len > buf.length) return null;
  const firstMask = (1 << (8 - len)) - 1;
  let size = buf[offset] & firstMask;
  let allOnes = size === firstMask;
  for (let i = 1; i < len; i++) {
    const b = buf[offset + i];
    if (b !== 0xff) allOnes = false;
    size = size * 256 + b;
  }
  return { size, unknown: allOnes, length: len };
}

function encodeVintSize(size: number, width = 8): Buffer {
  const out = Buffer.alloc(width);
  let val = BigInt(size);
  for (let i = width - 1; i >= 0; i--) {
    out[i] = Number(val & 0xffn);
    val >>= 8n;
  }
  out[0] |= 1 << (8 - width);
  return out;
}

function encodeUint(val: number): Buffer {
  if (val === 0) return Buffer.from([0]);
  const bytes: number[] = [];
  let v = val;
  while (v > 0) {
    bytes.unshift(v & 0xff);
    v = Math.floor(v / 256);
  }
  return Buffer.from(bytes);
}

function readUint(buf: Buffer, offset: number, size: number): number {
  let v = 0;
  for (let i = 0; i < size; i++) {
    v = v * 256 + buf[offset + i];
  }
  return v;
}

function makeElement(idBytes: number[], payload: Buffer): Buffer {
  const idBuf = Buffer.from(idBytes);
  const sizeWidth = payload.length < 127 ? 1 : payload.length < 16383 ? 2 : 4;
  const sizeBuf = encodeVintSize(payload.length, sizeWidth);
  return Buffer.concat([idBuf, sizeBuf, payload]);
}

export function isValidWebmHeader(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
}

export function inspectWebm(buf: Buffer): WebmInspection {
  const hasEBML = isValidWebmHeader(buf);
  if (!hasEBML) {
    return {
      isValidWebm: false,
      hasEBML: false,
      hasSegment: false,
      hasInfo: false,
      hasTracks: false,
      hasCues: false,
      hasDuration: false,
      clusterCount: 0,
      durationMs: null,
    };
  }

  let offset = 0;
  let hasSegment = false;
  let hasInfo = false;
  let hasTracks = false;
  let hasCues = false;
  let hasDuration = false;
  let clusterCount = 0;
  let timecodeScale = 1_000_000;
  let rawDuration: number | null = null;

  // Read top-level EBML + Segment
  while (offset < buf.length) {
    const idInfo = readElementId(buf, offset);
    if (!idInfo) break;
    const sizeInfo = readDataSize(buf, offset + idInfo.length);
    if (!sizeInfo) break;
    const dataStart = offset + idInfo.length + sizeInfo.length;
    const dataEnd = sizeInfo.unknown ? buf.length : Math.min(buf.length, dataStart + sizeInfo.size);

    if (idInfo.id === 0x18538067) {
      hasSegment = true;
      let segPos = dataStart;
      while (segPos < dataEnd) {
        const cid = readElementId(buf, segPos);
        if (!cid) break;
        const csize = readDataSize(buf, segPos + cid.length);
        if (!csize) break;
        const cStart = segPos + cid.length + csize.length;
        const cEnd = csize.unknown ? dataEnd : Math.min(dataEnd, cStart + csize.size);

        if (cid.id === 0x1549a966) {
          hasInfo = true;
          let infoPos = cStart;
          while (infoPos < cEnd) {
            const iid = readElementId(buf, infoPos);
            if (!iid) break;
            const isize = readDataSize(buf, infoPos + iid.length);
            if (!isize) break;
            const iStart = infoPos + iid.length + isize.length;
            const iEnd = Math.min(cEnd, iStart + isize.size);
            if (iid.id === 0x2ad7b1 && iEnd - iStart <= 8) {
              timecodeScale = readUint(buf, iStart, iEnd - iStart) || 1_000_000;
            } else if (iid.id === 0x4489) {
              hasDuration = true;
              if (iEnd - iStart === 4) rawDuration = buf.readFloatBE(iStart);
              else if (iEnd - iStart === 8) rawDuration = buf.readDoubleBE(iStart);
            }
            infoPos = iEnd;
          }
        } else if (cid.id === 0x1654ae6b) {
          hasTracks = true;
        } else if (cid.id === 0x1c53bb6b) {
          hasCues = true;
        } else if (cid.id === 0x1f43b675) {
          clusterCount++;
        }

        if (cEnd <= segPos) break;
        segPos = cEnd;
      }
      break;
    }

    if (dataEnd <= offset) break;
    offset = dataEnd;
  }

  const durationMs =
    rawDuration !== null && Number.isFinite(rawDuration)
      ? Math.round((rawDuration * timecodeScale) / 1_000_000)
      : null;

  return {
    isValidWebm: hasEBML && hasSegment && hasInfo && hasTracks,
    hasEBML,
    hasSegment,
    hasInfo,
    hasTracks,
    hasCues,
    hasDuration,
    clusterCount,
    durationMs,
  };
}

/**
 * Ensures a WebM buffer has Info.Duration and Segment.Cues for seeking.
 */
export function fixWebmDurationAndCues(
  buf: Buffer,
  fallbackDurationMs = 0
): { buffer: Buffer; modified: boolean; inspection: WebmInspection } {
  const initial = inspectWebm(buf);
  if (!initial.isValidWebm || (initial.hasDuration && initial.hasCues)) {
    return { buffer: buf, modified: false, inspection: initial };
  }

  try {
    // Locate EBML header and Segment
    const ebmlId = readElementId(buf, 0);
    if (!ebmlId || ebmlId.id !== 0x1a45dfa3) {
      return { buffer: buf, modified: false, inspection: initial };
    }
    const ebmlSize = readDataSize(buf, ebmlId.length);
    if (!ebmlSize) return { buffer: buf, modified: false, inspection: initial };
    const ebmlEnd = ebmlId.length + ebmlSize.length + ebmlSize.size;
    const ebmlSection = buf.subarray(0, ebmlEnd);

    const segId = readElementId(buf, ebmlEnd);
    if (!segId || segId.id !== 0x18538067) {
      return { buffer: buf, modified: false, inspection: initial };
    }
    const segSize = readDataSize(buf, ebmlEnd + segId.length);
    if (!segSize) return { buffer: buf, modified: false, inspection: initial };
    const segDataStart = ebmlEnd + segId.length + segSize.length;
    const segDataEnd = segSize.unknown ? buf.length : Math.min(buf.length, segDataStart + segSize.size);

    let infoChunk: Buffer | null = null;
    let tracksChunk: Buffer | null = null;
    const clusters: Array<{ timecode: number; raw: Buffer }> = [];
    let timecodeScale = 1_000_000;
    let trackNumber = 1;

    let pos = segDataStart;
    while (pos < segDataEnd) {
      const cid = readElementId(buf, pos);
      if (!cid) break;
      const csize = readDataSize(buf, pos + cid.length);
      if (!csize) break;
      const cStart = pos + cid.length + csize.length;
      const cEnd = csize.unknown ? segDataEnd : Math.min(segDataEnd, cStart + csize.size);

      if (cid.id === 0x1549a966) {
        // Parse Info children, keep everything except Duration (we'll rewrite Duration cleanly)
        const keptInfoParts: Buffer[] = [];
        let ipos = cStart;
        while (ipos < cEnd) {
          const iid = readElementId(buf, ipos);
          if (!iid) break;
          const isize = readDataSize(buf, ipos + iid.length);
          if (!isize) break;
          const iStart = ipos + iid.length + isize.length;
          const iEnd = Math.min(cEnd, iStart + isize.size);
          if (iid.id === 0x2ad7b1 && iEnd - iStart <= 8) {
            timecodeScale = readUint(buf, iStart, iEnd - iStart) || 1_000_000;
            keptInfoParts.push(buf.subarray(ipos, iEnd));
          } else if (iid.id !== 0x4489) {
            keptInfoParts.push(buf.subarray(ipos, iEnd));
          }
          ipos = iEnd;
        }
        infoChunk = Buffer.concat(keptInfoParts);
      } else if (cid.id === 0x1654ae6b) {
        tracksChunk = buf.subarray(pos, cEnd);
        // Try reading first TrackNumber (0xd7)
        let tpos = cStart;
        while (tpos < cEnd) {
          const tid = readElementId(buf, tpos);
          if (!tid) break;
          const tsize = readDataSize(buf, tpos + tid.length);
          if (!tsize) break;
          const tStart = tpos + tid.length + tsize.length;
          const tEnd = Math.min(cEnd, tStart + tsize.size);
          if (tid.id === 0xae) {
            let epos = tStart;
            while (epos < tEnd) {
              const eid = readElementId(buf, epos);
              if (!eid) break;
              const esize = readDataSize(buf, epos + eid.length);
              if (!esize) break;
              const eStart = epos + eid.length + esize.length;
              const eEnd = Math.min(tEnd, eStart + esize.size);
              if (eid.id === 0xd7 && eEnd - eStart <= 4) {
                trackNumber = readUint(buf, eStart, eEnd - eStart) || 1;
                break;
              }
              epos = eEnd;
            }
            break;
          }
          tpos = tEnd;
        }
      } else if (cid.id === 0x1f43b675) {
        // Cluster: read Timecode (0xe7)
        let tc = 0;
        let clPos = cStart;
        while (clPos < cEnd) {
          const elId = readElementId(buf, clPos);
          if (!elId) break;
          const elSize = readDataSize(buf, clPos + elId.length);
          if (!elSize) break;
          const elStart = clPos + elId.length + elSize.length;
          const elEnd = Math.min(cEnd, elStart + elSize.size);
          if (elId.id === 0xe7 && elEnd - elStart <= 8) {
            tc = readUint(buf, elStart, elEnd - elStart);
            break;
          }
          clPos = elEnd;
        }
        clusters.push({ timecode: tc, raw: buf.subarray(pos, cEnd) });
      }

      if (cEnd <= pos) break;
      pos = cEnd;
    }

    if (!infoChunk || !tracksChunk || clusters.length === 0) {
      return { buffer: buf, modified: false, inspection: initial };
    }

    const lastTc = clusters[clusters.length - 1].timecode;
    const durationMs = Math.max(fallbackDurationMs, lastTc > 0 ? lastTc + 1000 : fallbackDurationMs);
    const durationTicks = (durationMs * 1_000_000) / timecodeScale;
    const durBuf = Buffer.alloc(8);
    durBuf.writeDoubleBE(durationTicks, 0);
    const durEl = makeElement([0x44, 0x89], durBuf);

    const newInfoEl = makeElement([0x15, 0x49, 0xa9, 0x66], Buffer.concat([infoChunk, durEl]));
    const clustersBuf = Buffer.concat(clusters.map((c) => c.raw));

    // Build Cues with offsets relative to Segment data start:
    // Layout inside Segment: [newInfoEl][tracksChunk][cuesEl][clusters...]
    // We compute cuesEl size iteratively (2 passes) because CueClusterPosition depends on cuesEl.length
    const buildCues = (baseOffset: number): Buffer => {
      let runningOffset = baseOffset;
      const cuePoints: Buffer[] = [];
      for (const cl of clusters) {
        const cueTimeEl = makeElement([0xb3], encodeUint(cl.timecode));
        const cueTrackEl = makeElement([0xf7], encodeUint(trackNumber));
        const cuePosEl = makeElement([0xf1], encodeUint(runningOffset));
        const cueTrackPositionsEl = makeElement([0xb7], Buffer.concat([cueTrackEl, cuePosEl]));
        cuePoints.push(makeElement([0xbb], Buffer.concat([cueTimeEl, cueTrackPositionsEl])));
        runningOffset += cl.raw.length;
      }
      return makeElement([0x1c, 0x53, 0xbb, 0x6b], Buffer.concat(cuePoints));
    };

    const preCuesLen = newInfoEl.length + tracksChunk.length;
    let cuesEl = buildCues(preCuesLen + 1024);
    for (let pass = 0; pass < 3; pass++) {
      const nextCues = buildCues(preCuesLen + cuesEl.length);
      if (nextCues.length === cuesEl.length) {
        cuesEl = nextCues;
        break;
      }
      cuesEl = nextCues;
    }

    const segBody = Buffer.concat([newInfoEl, tracksChunk, cuesEl, clustersBuf]);
    const segHeader = Buffer.concat([Buffer.from([0x18, 0x53, 0x80, 0x67]), encodeVintSize(segBody.length, 8)]);
    const fixed = Buffer.concat([ebmlSection, segHeader, segBody]);
    return { buffer: fixed, modified: true, inspection: inspectWebm(fixed) };
  } catch {
    return { buffer: buf, modified: false, inspection: initial };
  }
}
