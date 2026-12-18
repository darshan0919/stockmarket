'use strict';

const zlib = require('zlib');

/**
 * Extract the first file entry from a ZIP Buffer without external dependencies.
 * Reads the Central Directory (handling entries where the local header leaves
 * compressed size as 0 behind a data descriptor).
 *
 * @param {Buffer} buf - Raw ZIP archive bytes
 * @returns {string} UTF-8 text of the extracted first entry
 */
function unzipFirstText(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('unzipFirstText: invalid ZIP buffer');
  }

  let eocd = -1;
  const minOff = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOff; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) {
    throw new Error('unzipFirstText: EOCD signature not found');
  }

  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (cdOffset + 46 > buf.length || buf.readUInt32LE(cdOffset) !== 0x02014b50) {
    throw new Error('unzipFirstText: invalid Central Directory header');
  }

  const method = buf.readUInt16LE(cdOffset + 10);
  const compSize = buf.readUInt32LE(cdOffset + 20);
  const localHdrOff = buf.readUInt32LE(cdOffset + 42);
  const lNameLen = buf.readUInt16LE(localHdrOff + 26);
  const lExtraLen = buf.readUInt16LE(localHdrOff + 28);
  const dataStart = localHdrOff + 30 + lNameLen + lExtraLen;
  const compressed = buf.subarray(dataStart, dataStart + compSize);

  if (method === 0) return compressed.toString('utf8');
  if (method === 8) return zlib.inflateRawSync(compressed).toString('utf8');
  throw new Error(`unzipFirstText: unsupported compression method ${method}`);
}

module.exports = { unzipFirstText };
