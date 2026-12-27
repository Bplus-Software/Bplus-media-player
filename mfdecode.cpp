// Media Foundation decode bridge (skeleton) for the B+ Media Player (Windows) edition.
//
// Decodes a file with Windows' own decoders and writes a simple framed stream so the app
// can paint frames and play audio without carrying any H.264/HEVC/AAC decoder of its own.
//
//   mfdecode.exe <file> <out.bin> [--seek-ms N] [--max-frames N] [--no-audio]
//
// Framing (little endian):
//   video: 'B' 'P' | u32 pts_ms | u32 dur_ms | u16 w | u16 h | u8 format(1=NV12) | u32 len | payload
//   audio: 'B' 'A' | u32 pts_ms | u32 len | u32 rate | u16 channels | u16 bits | payload
//   end:   'B' 'E' | u32 frames | u32 audioPackets | u32 elapsedMs
// A JSON line per event goes to stderr for logging.
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <stdio.h>
#include <string>
#include <vector>

#pragma comment(lib, "mfplat.lib")
#pragma comment(lib, "mfreadwrite.lib")
#pragma comment(lib, "mfuuid.lib")
#pragma comment(lib, "ole32.lib")

static FILE* g_out = nullptr;

static void logj(const char* fmt, ...) {
  va_list a; va_start(a, fmt);
  vfprintf(stderr, fmt, a);
  va_end(a);
  fputc('\n', stderr); fflush(stderr);
}

static bool writeAll(const void* p, size_t n) { return g_out && fwrite(p, 1, n, g_out) == n; }
static void u8v(unsigned char v) { writeAll(&v, 1); }
static void u16v(unsigned short v) { unsigned char b[2] = { (unsigned char)(v & 0xff), (unsigned char)(v >> 8) }; writeAll(b, 2); }
static void u32v(unsigned int v) { unsigned char b[4]; for (int i = 0; i < 4; ++i) b[i] = (unsigned char)((v >> (8 * i)) & 0xff); writeAll(b, 4); }

static unsigned int ms(LONGLONG t) { return t < 0 ? 0u : (unsigned int)(t / 10000); }

int main(int argc, char** argv) {
  if (argc < 3) { fprintf(stderr, "usage: mfdecode.exe <file> <out.bin> [--seek-ms N] [--max-frames N] [--no-audio]\n"); return 2; }
  std::string path = argv[1], outPath = argv[2];
  int seekMs = 0, maxFrames = 0; bool audio = true;
  for (int i = 3; i < argc; ++i) {
    std::string a = argv[i];
    if (a == "--seek-ms" && i + 1 < argc) seekMs = atoi(argv[++i]);
    else if (a == "--max-frames" && i + 1 < argc) maxFrames = atoi(argv[++i]);
    else if (a == "--no-audio") audio = false;
  }
  CoInitializeEx(nullptr, COINIT_MULTITHREADED);
  if (FAILED(MFStartup(MF_VERSION, MFSTARTUP_FULL))) { logj("{\"mfstartup\":\"failed\"}"); return 1; }
  g_out = fopen(outPath.c_str(), "wb");
  if (!g_out) { logj("{\"out\":\"cannot open\"}"); return 1; }

  std::wstring wpath(path.begin(), path.end());
  IMFSourceReader* reader = nullptr;
  HRESULT hr = MFCreateSourceReaderFromURL(wpath.c_str(), nullptr, &reader);
  logj("{\"open\":\"0x%08lx\"}", (unsigned long)hr);
  if (FAILED(hr) || !reader) return 1;

  LARGE_INTEGER t0; QueryPerformanceCounter(&t0);

  // Video to NV12 (what the renderer's shader expects)
  IMFMediaType* vt = nullptr; MFCreateMediaType(&vt);
  vt->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
  vt->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_NV12);
  bool haveVideo = SUCCEEDED(reader->SetCurrentMediaType((DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, nullptr, vt));
  vt->Release();
  logj("{\"video_nv12\":%s}", haveVideo ? "true" : "false");

  unsigned int rate = 0, channels = 0, bits = 16;
  if (audio) {
    IMFMediaType* at = nullptr; MFCreateMediaType(&at);
    at->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
    at->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_PCM);
    bool okA = SUCCEEDED(reader->SetCurrentMediaType((DWORD)MF_SOURCE_READER_FIRST_AUDIO_STREAM, nullptr, at));
    at->Release();
    logj("{\"audio_pcm\":%s}", okA ? "true" : "false");
    if (okA) {
      IMFMediaType* cur = nullptr;
      if (SUCCEEDED(reader->GetCurrentMediaType((DWORD)MF_SOURCE_READER_FIRST_AUDIO_STREAM, &cur)) && cur) {
        cur->GetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, &rate);
        cur->GetUINT32(MF_MT_AUDIO_NUM_CHANNELS, &channels);
        cur->GetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, &bits);
        cur->Release();
      }
      logj("{\"audio_rate\":%u,\"audio_channels\":%u,\"audio_bits\":%u}", rate, channels, bits);
    } else audio = false;
  }
  if (seekMs > 0) {
    PROPVARIANT sp{}; sp.vt = VT_I8; sp.hVal.QuadPart = (LONGLONG)seekMs * 10000;
    HRESULT shr = reader->SetCurrentPosition(GUID_NULL, sp);
    logj("{\"seek_ms\":%d,\"hr\":\"0x%08lx\"}", seekMs, (unsigned long)shr);
  }

  unsigned int frames = 0, packets = 0;
  bool videoDone = !haveVideo, audioDone = !audio;
  while (!(videoDone && audioDone)) {
    DWORD flags = 0; LONGLONG ts = 0; IMFSample* s = nullptr;
    DWORD stream = videoDone ? (DWORD)MF_SOURCE_READER_FIRST_AUDIO_STREAM : (DWORD)MF_SOURCE_READER_ALL_STREAMS;
    HRESULT r = reader->ReadSample(stream, 0, nullptr, &flags, &ts, &s);
    if (FAILED(r)) { logj("{\"read_hr\":\"0x%08lx\"}", (unsigned long)r); break; }
    if (flags & MF_SOURCE_READERF_ENDOFSTREAM) {
      // one stream ended; if video is done and audio remains, keep reading audio until it ends too
      if (videoDone) { audioDone = true; break; }
      videoDone = true;
      if (s) s->Release();
      continue;
    }
    if (s) {
      LONGLONG dur = 0; s->GetSampleDuration(&dur);
      IMFMediaBuffer* buf = nullptr;
      if (SUCCEEDED(s->ConvertToContiguousBuffer(&buf)) && buf) {
        BYTE* p = nullptr; DWORD cb = 0;
        if (SUCCEEDED(buf->Lock(&p, nullptr, &cb)) && cb) {
          if (!videoDone && frames < 100000) {
            UINT32 w = 0, h = 0;
            IMFMediaType* cur = nullptr;
            if (SUCCEEDED(reader->GetCurrentMediaType((DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, &cur)) && cur) {
              MFGetAttributeSize(cur, MF_MT_FRAME_SIZE, &w, &h); cur->Release();
            }
            u8v('B'); u8v('P'); u32v(ms(ts)); u32v(ms(dur)); u16v((unsigned short)w); u16v((unsigned short)h); u8v(1); u32v(cb);
            writeAll(p, cb);
            ++frames;
            if (maxFrames && (int)frames >= maxFrames) videoDone = true;
          } else if (audio) {
            u8v('B'); u8v('A'); u32v(ms(ts)); u32v(cb); u32v(rate); u16v((unsigned short)channels); u16v((unsigned short)bits);
            writeAll(p, cb);
            ++packets;
          }
        }
        buf->Unlock(); buf->Release();
      }
      s->Release();
    }
  }
  LARGE_INTEGER t1, f; QueryPerformanceCounter(&t1); QueryPerformanceFrequency(&f);
  unsigned int elapsed = (unsigned int)((t1.QuadPart - t0.QuadPart) * 1000 / f.QuadPart);
  u8v('B'); u8v('E'); u32v(frames); u32v(packets); u32v(elapsed);
  fflush(g_out); fclose(g_out);
  logj("{\"frames\":%u,\"audio_packets\":%u,\"elapsed_ms\":%u,\"out\":\"%s\"}", frames, packets, elapsed, outPath.c_str());
  reader->Release(); MFShutdown(); CoUninitialize();
  return frames > 0 ? 0 : 3;
}
