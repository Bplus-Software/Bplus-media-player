// Fallback decoder for the streams Windows has no decoder for.
//
// Media Foundation stays the demuxer and the first decoder. When it cannot give us an output type
// for a stream (AC3, E-AC3 and DTS sound; HEVC, MPEG-2, VP9 and AV1 picture on a machine without
// the matching Windows extension), the source reader is asked for the compressed samples instead
// and this file decodes them with the LGPL FFmpeg build the installer carries.
//
// Nothing here runs unless Media Foundation failed first.
#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

namespace fb {

// True when the FFmpeg libraries loaded. The app reports a film as undecodable only when this is
// false and Windows had no decoder either.
bool available();

// Why the last call failed, for the log. Never null, never empty.
const char* lastError();
void clearError();

// ---- video ---------------------------------------------------------------------------------
// Opens a video decoder for a compressed stream. codecName is FFmpeg's decoder name ("hevc",
// "mpeg2video", "vp9", "av1"); width/height come from the container.
bool openVideo(const char* codecName, int width, int height);
// Decodes one compressed packet. Returns true when a picture came out, in which case `nv12`
// holds width*height*3/2 bytes and `ptsMs` the picture's timestamp when the container gave one.
bool decodeVideo(const uint8_t* data, size_t size, int64_t ptsMs, std::vector<uint8_t>& nv12, int64_t& outPtsMs, int& outW, int& outH);
void closeVideo();

// ---- audio ---------------------------------------------------------------------------------
// Opens an audio decoder for a compressed stream ("ac3", "eac3", "dca").
bool openAudio(const char* codecName, int sampleRate, int channels);
// The decoder's own output format, known once it is open; 0 until then.
void audioFormat(int& rate, int& channels);
// Decodes one compressed packet into interleaved signed 16-bit PCM.
bool decodeAudio(const uint8_t* data, size_t size, int64_t ptsMs, std::vector<uint8_t>& pcm, int64_t& outPtsMs);
void closeAudio();

} // namespace fb
