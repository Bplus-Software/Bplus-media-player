// See fallback.h. FFmpeg's stable C API only: find the decoder by name, feed it packets, take
// frames. Video frames are converted to NV12 because that is what the renderer's painter expects;
// audio frames are converted to interleaved signed 16-bit PCM because that is what the WebAudio
// path expects. Both conversions happen here so nothing above this file needs to know which
// decoder produced the picture or the sound.
#include "fallback.h"

#include <cstring>

extern "C" {
#include <libavcodec/avcodec.h>
#include <libavutil/error.h>
#include <libswresample/swresample.h>
}

namespace {

AVCodecContext* gVideo = nullptr;
AVFrame* gVideoFrame = nullptr;
AVPacket* gVideoPacket = nullptr;

AVCodecContext* gAudio = nullptr;
AVFrame* gAudioFrame = nullptr;
AVPacket* gAudioPacket = nullptr;
SwrContext* gSwr = nullptr;
int gAudioRate = 0, gAudioChannels = 0;

AVCodecContext* openByName(const char* name) {
  const AVCodec* codec = avcodec_find_decoder_by_name(name);
  if (!codec) return nullptr;
  AVCodecContext* ctx = avcodec_alloc_context3(codec);
  if (!ctx) return nullptr;
  ctx->thread_count = 0; // let FFmpeg pick
  if (avcodec_open2(ctx, codec, nullptr) < 0) { avcodec_free_context(&ctx); return nullptr; }
  return ctx;
}

// Returns the FFmpeg result code: 0 or positive when the packet was taken, negative on failure.
int sendPacket(AVCodecContext* ctx, AVPacket* pkt, const uint8_t* data, size_t size, int64_t ptsMs) {
  av_packet_unref(pkt);
  int rc = av_new_packet(pkt, (int)size);
  if (rc < 0) return rc;
  memcpy(pkt->data, data, size);
  pkt->pts = ptsMs;
  return avcodec_send_packet(ctx, pkt);
}

// Planar YUV 4:2:0 -> NV12 (Y plane, then interleaved UV). Covers the 8-bit formats these decoders
// produce; anything else is refused rather than painted wrong.
bool yuvToNv12(const AVFrame* f, std::vector<uint8_t>& out) {
  if (f->format != AV_PIX_FMT_YUV420P && f->format != AV_PIX_FMT_YUVJ420P) return false;
  const int w = f->width, h = f->height;
  if (w <= 0 || h <= 0) return false;
  out.resize((size_t)w * h * 3 / 2);
  for (int y = 0; y < h; ++y) memcpy(&out[(size_t)y * w], f->data[0] + (size_t)y * f->linesize[0], (size_t)w);
  uint8_t* uv = &out[(size_t)w * h];
  for (int y = 0; y < h / 2; ++y) {
    const uint8_t* u = f->data[1] + (size_t)y * f->linesize[1];
    const uint8_t* v = f->data[2] + (size_t)y * f->linesize[2];
    for (int x = 0; x < w / 2; ++x) {
      uv[(size_t)y * w + x * 2] = u[x];
      uv[(size_t)y * w + x * 2 + 1] = v[x];
    }
  }
  return true;
}

} // namespace

namespace fb {
static char gError[256] = "none";
const char* lastError() { return gError; }
void clearError() { snprintf(gError, sizeof(gError), "none"); }
static void setError(const char* what, int code) {
  char buf[128] = {0};
  if (code != 0) av_strerror(code, buf, sizeof(buf));
  snprintf(gError, sizeof(gError), "%s%s%s", what, code ? ": " : "", buf);
}


bool available() { return avcodec_find_decoder_by_name("hevc") != nullptr; }

bool openVideo(const char* codecName, int width, int height) {
  closeVideo();
  gVideo = openByName(codecName);
  if (!gVideo) return false;
  gVideoFrame = av_frame_alloc();
  gVideoPacket = av_packet_alloc();
  if (!gVideoFrame || !gVideoPacket) { closeVideo(); return false; }
  (void)width; (void)height; // the decoder reports the real size in the frame
  return true;
}

bool decodeVideo(const uint8_t* data, size_t size, int64_t ptsMs, std::vector<uint8_t>& nv12, int64_t& outPtsMs, int& outW, int& outH) {
  if (!gVideo || !gVideoFrame || !gVideoPacket) return false;
  int vrc = sendPacket(gVideo, gVideoPacket, data, size, ptsMs);
  if (vrc < 0) { setError("send", vrc); return false; }
  if (avcodec_receive_frame(gVideo, gVideoFrame) < 0) return false;
  const bool ok = yuvToNv12(gVideoFrame, nv12);
  if (ok) {
    outPtsMs = gVideoFrame->pts >= 0 ? gVideoFrame->pts : ptsMs;
    outW = gVideoFrame->width; outH = gVideoFrame->height;
  }
  av_frame_unref(gVideoFrame);
  return ok;
}

void closeVideo() {
  if (gVideoFrame) { av_frame_free(&gVideoFrame); gVideoFrame = nullptr; }
  if (gVideoPacket) { av_packet_free(&gVideoPacket); gVideoPacket = nullptr; }
  if (gVideo) { avcodec_free_context(&gVideo); gVideo = nullptr; }
}

// Containers mislabel compressed audio often enough (a DTS track tagged as Dolby Digital Plus,
// say) that the name from the container is a hint, not an answer: if the named decoder cannot
// produce a frame, the other two are tried on the same packet.
static const char* gAudioNames[3] = {nullptr, nullptr, nullptr};
static int gAudioNameCount = 0, gAudioNameIndex = 0;

static bool openAudioAt(int index, int sampleRate, int channels) {
  if (index < 0 || index >= gAudioNameCount) return false;
  if (gAudio) { avcodec_free_context(&gAudio); gAudio = nullptr; }
  if (gSwr) swr_free(&gSwr);
  gAudio = openByName(gAudioNames[index]);
  if (!gAudio) return false;
  gAudioNameIndex = index;
  gAudioRate = sampleRate > 0 ? sampleRate : 48000;
  gAudioChannels = channels > 0 ? channels : 2;
  return true;
}

bool openAudio(const char* codecName, int sampleRate, int channels) {
  closeAudio();
  gAudioNameCount = 0;
  if (codecName) gAudioNames[gAudioNameCount++] = codecName;
  const char* others[3] = {"ac3", "eac3", "dca"};
  for (int i = 0; i < 3; ++i) {
    if (codecName && strcmp(others[i], codecName) == 0) continue;
    if (gAudioNameCount < 3) gAudioNames[gAudioNameCount++] = others[i];
  }
  if (!gAudioFrame) gAudioFrame = av_frame_alloc();
  if (!gAudioPacket) gAudioPacket = av_packet_alloc();
  if (!gAudioFrame || !gAudioPacket) { setError("no frame or packet", 0); return false; }
  if (!openAudioAt(0, sampleRate, channels)) { setError("no such decoder", 0); return false; }
  return true;
}


void audioFormat(int& rate, int& channels) { rate = gAudioRate; channels = gAudioChannels; }

bool decodeAudio(const uint8_t* data, size_t size, int64_t ptsMs, std::vector<uint8_t>& pcm, int64_t& outPtsMs) {
  if (!gAudio || !gAudioFrame || !gAudioPacket) { setError("audio decoder not open", 0); return false; }
  // Media Foundation hands AC3 out in its SPDIF wrapper: an 8-byte IEC 61937 header, then the
  // Dolby frame. The decoder wants the frame itself.
  const uint8_t* pkt = data; size_t pktSize = size;
  if (size > 8 && data[0] == 0x72 && data[1] == 0xF8 && !(data[2] == 0x0B && data[3] == 0x77)) {
    size_t off = 0;
    for (size_t i = 0; i + 1 < size && i < 16; i += 2) {
      if (data[i] == 0x0B && data[i + 1] == 0x77) { off = i; break; }
    }
    if (off && off < size) { pkt = data + off; pktSize = size - off; }
  }
  int rc = sendPacket(gAudio, gAudioPacket, pkt, pktSize, ptsMs);
  if (rc < 0) { setError("send", rc); rc = -1; }
  else {
    rc = avcodec_receive_frame(gAudio, gAudioFrame);
    if (rc < 0) setError("receive", rc);
  }
  if (rc < 0) {
    // Wrong decoder for this stream: try the next candidate on the same packet.
    while (gAudioNameIndex + 1 < gAudioNameCount) {
      int nextIndex = gAudioNameIndex + 1;
      int rate = gAudioRate, ch = gAudioChannels;
      if (!openAudioAt(nextIndex, rate, ch)) continue;
      rc = sendPacket(gAudio, gAudioPacket, pkt, pktSize, ptsMs);
      if (rc >= 0 && avcodec_receive_frame(gAudio, gAudioFrame) >= 0) break;
      rc = -1;
    }
    if (rc < 0) return false;
  }

  if (!gSwr) {
    AVChannelLayout in, out;
    av_channel_layout_default(&in, gAudioFrame->ch_layout.nb_channels);
    av_channel_layout_default(&out, gAudioChannels);
    int rc = swr_alloc_set_opts2(&gSwr, &out, AV_SAMPLE_FMT_S16, gAudioRate, &in,
                                 (AVSampleFormat)gAudioFrame->format, gAudioFrame->sample_rate, 0, nullptr);
    av_channel_layout_uninit(&in);
    av_channel_layout_uninit(&out);
    if (rc < 0 || !gSwr || swr_init(gSwr) < 0) {
      if (gSwr) swr_free(&gSwr);
      av_frame_unref(gAudioFrame);
      return false;
    }
  }

  const int maxOut = (int)av_rescale_rnd(swr_get_delay(gSwr, gAudioFrame->sample_rate) + gAudioFrame->nb_samples,
                                         gAudioRate, gAudioFrame->sample_rate, AV_ROUND_UP);
  if (maxOut <= 0) { av_frame_unref(gAudioFrame); return false; }
  pcm.resize((size_t)maxOut * gAudioChannels * 2);
  uint8_t* outPlanes[1] = { pcm.data() };
  const int got = swr_convert(gSwr, outPlanes, maxOut, (const uint8_t**)gAudioFrame->extended_data, gAudioFrame->nb_samples);
  av_frame_unref(gAudioFrame);
  if (got <= 0) return false;
  pcm.resize((size_t)got * gAudioChannels * 2);
  outPtsMs = ptsMs;
  return true;
}

void closeAudio() {
  if (gSwr) swr_free(&gSwr);
  if (gAudioFrame) { av_frame_free(&gAudioFrame); gAudioFrame = nullptr; }
  if (gAudioPacket) { av_packet_free(&gAudioPacket); gAudioPacket = nullptr; }
  if (gAudio) { avcodec_free_context(&gAudio); gAudio = nullptr; }
}

} // namespace fb
