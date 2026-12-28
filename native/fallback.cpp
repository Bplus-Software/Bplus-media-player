// See fallback.h. FFmpeg's stable C API only: find the decoder by name, feed it packets, take
// frames. Video frames are converted to NV12 because that is what the renderer's painter expects;
// audio frames are converted to interleaved signed 16-bit PCM because that is what the WebAudio
// path expects. Both conversions happen here so nothing above this file needs to know which
// decoder produced the picture or the sound.
#include "fallback.h"

#include <cstring>

extern "C" {
#include <libavcodec/avcodec.h>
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

bool sendPacket(AVCodecContext* ctx, AVPacket* pkt, const uint8_t* data, size_t size, int64_t ptsMs) {
  av_packet_unref(pkt);
  if (av_new_packet(pkt, (int)size) < 0) return false;
  memcpy(pkt->data, data, size);
  pkt->pts = ptsMs;
  return avcodec_send_packet(ctx, pkt) >= 0;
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
  if (!sendPacket(gVideo, gVideoPacket, data, size, ptsMs)) return false;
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

bool openAudio(const char* codecName, int sampleRate, int channels) {
  closeAudio();
  gAudio = openByName(codecName);
  if (!gAudio) return false;
  gAudioFrame = av_frame_alloc();
  gAudioPacket = av_packet_alloc();
  if (!gAudioFrame || !gAudioPacket) { closeAudio(); return false; }
  gAudioRate = sampleRate > 0 ? sampleRate : 48000;
  gAudioChannels = channels > 0 ? channels : 2;
  return true;
}

bool decodeAudio(const uint8_t* data, size_t size, int64_t ptsMs, std::vector<uint8_t>& pcm, int64_t& outPtsMs) {
  if (!gAudio || !gAudioFrame || !gAudioPacket) return false;
  if (!sendPacket(gAudio, gAudioPacket, data, size, ptsMs)) return false;
  if (avcodec_receive_frame(gAudio, gAudioFrame) < 0) return false;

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
