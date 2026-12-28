// B+ Media Player (Windows edition): decode bridge on Windows' own decoders.
//
// mfstream.exe <file> [--start-ms N] [--no-audio]
//
// Decodes with Media Foundation (H.264 and AAC come from Windows, nothing is bundled) and
// writes framed packets on stdout. Text commands arrive on stdin: play, pause, seek <ms>,
// rate <x>, quit. A slow reader back-pressures the decoder through the pipe.
//
// Framing, little endian:
//   header: u16 magic 'MF' (0x464d) | u8 kind | u8 version(1)
//   INFO  (1): u32 jsonLen | utf8 {"durationMs":..,"width":..,"height":..,"fps":..,"audio":{..}|null}
//   VIDEO (2): u32 ptsMs | u16 w | u16 h | u8 format(1=NV12) | u32 len | payload
//   AUDIO (3): u32 ptsMs | u16 rate | u16 channels | u16 bits | u32 len | payload
//   END   (4): u32 frames | u32 audioPackets | u32 elapsedMs
//   ERROR (5): u32 len | utf8 message
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <stdio.h>
#include <stdarg.h>
#include <string>
#include <ctype.h>
#include <deque>
#include <vector>
#include "fallback.h"
#include <string.h>

#pragma comment(lib, "mfplat.lib")
#pragma comment(lib, "mfreadwrite.lib")
#pragma comment(lib, "mfuuid.lib")
#pragma comment(lib, "ole32.lib")

static HANDLE g_in = nullptr;

static void logj(const char* fmt, ...) {
  va_list a; va_start(a, fmt);
  vfprintf(stderr, fmt, a);
  va_end(a);
  fputc('\n', stderr); fflush(stderr);
}

static bool writeAll(const void* p, size_t n) {
  const unsigned char* b = (const unsigned char*)p;
  while (n) {
    DWORD wrote = 0;
    if (!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), b, (DWORD)n, &wrote, nullptr) || wrote == 0) return false;
    b += wrote; n -= wrote;
  }
  return true;
}
static void w8(unsigned char v) { writeAll(&v, 1); }
static void w16(unsigned short v) { unsigned char b[2] = { (unsigned char)(v & 0xff), (unsigned char)(v >> 8) }; writeAll(b, 2); }
static void w32(unsigned int v) { unsigned char b[4]; for (int i = 0; i < 4; ++i) b[i] = (unsigned char)((v >> (8 * i)) & 0xff); writeAll(b, 4); }
static void header(unsigned char kind) { w16(0x464d); w8(kind); w8(1); }

static void sendInfo(const std::string& json) { header(1); w32((unsigned int)json.size()); writeAll(json.data(), json.size()); }
static void sendVideo(unsigned int pts, unsigned short w, unsigned short h, const unsigned char* d, unsigned int len) {
  // 18-byte header: magic/kind/version(4) | pts(4) | w(2) | h(2) | format(1) | pad(1) | len(4)
  header(2); w32(pts); w16(w); w16(h); w8(1); w8(0); w32(len); writeAll(d, len);
}
static void sendAudio(unsigned int pts, unsigned short rate, unsigned short ch, unsigned short bits, const unsigned char* d, unsigned int len) {
  header(3); w32(pts); w16(rate); w16(ch); w16(bits); w32(len); writeAll(d, len);
}

// Formats Windows itself may have no decoder for. The subtype is what the file
// actually carries; each one maps to a decoder in the bundled fallback library.
static const GUID kAV1 = {0x31305641, 0x0000, 0x0010, {0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71}};
static const GUID kHEVC = {0x43564548, 0x0000, 0x0010, {0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71}};
static const GUID kHEVCES = {0x53564548, 0x0000, 0x0010, {0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71}};
static const GUID kMPEG2 = {0x00000050, 0x0000, 0x0010, {0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71}};
static const GUID kMPEG1 = {0x00000032, 0x0000, 0x0010, {0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71}};
static const GUID kVP90 = {0x30395056, 0x0000, 0x0010, {0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71}};
static const GUID kAC3 = {0x00002000, 0x0000, 0x0010, {0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71}};
static const GUID kEAC3 = {0x00002001, 0x0000, 0x0010, {0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71}};
static const GUID kDTS = {0x00002008, 0x0000, 0x0010, {0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71}};

static const char* fallbackNameFor(const GUID& g) {
  if (g == kHEVC || g == kHEVCES) return "hevc";
  if (g == kMPEG2) return "mpeg2video";
  if (g == kMPEG1) return "mpeg1video";
  if (g == kVP90) return "vp9";
  if (g == kAV1) return "av1";
  if (g == kAC3) return "ac3";
  if (g == kEAC3) return "eac3";
  if (g == kDTS) return "dca";
  return nullptr;
}

static void sendEnd(unsigned int frames, unsigned int audioPackets, unsigned int elapsed) { header(4); w32(frames); w32(audioPackets); w32(elapsed); }
static void sendError(const std::string& m) { header(5); w32((unsigned int)m.size()); writeAll(m.data(), m.size()); }

static unsigned int ms(LONGLONG t) { return t < 0 ? 0u : (unsigned int)(t / 10000); }

static std::deque<std::string> pollCommands() {
  std::deque<std::string> out;
  DWORD avail = 0;
  if (!PeekNamedPipe(g_in, nullptr, 0, nullptr, &avail, nullptr) || avail == 0) return out;
  static std::string buf;
  char tmp[4096];
  DWORD got = 0;
  DWORD want = avail < sizeof(tmp) ? avail : (DWORD)sizeof(tmp);
  if (!ReadFile(g_in, tmp, want, &got, nullptr) || !got) return out;
  buf.append(tmp, got);
  size_t nl;
  while ((nl = buf.find('\n')) != std::string::npos) {
    out.push_back(buf.substr(0, nl));
    buf.erase(0, nl + 1);
  }
  return out;
}

int main(int argc, char** argv) {
  if (argc < 2) { fprintf(stderr, "usage: mfstream.exe <file> [--start-ms N] [--no-audio]\n"); return 2; }
  std::string path = argv[1];
  int startMs = 0; bool wantAudio = true;
  for (int i = 2; i < argc; ++i) {
    std::string a = argv[i];
    if (a == "--start-ms" && i + 1 < argc) startMs = atoi(argv[++i]);
    else if (a == "--no-audio") wantAudio = false;
  }
  g_in = GetStdHandle(STD_INPUT_HANDLE);
  logj("{\"argv\":\"%s\",\"argc\":%d}", path.c_str(), argc);
  // Relative paths are fine; normalise whatever we are given so a stray leading slash cannot
  // turn a drive path into something Media Foundation refuses.
  {
    wchar_t full[MAX_PATH * 2];
    std::wstring w(path.begin(), path.end());
    DWORD n = GetFullPathNameW(w.c_str(), (DWORD)(sizeof(full) / sizeof(full[0])), full, nullptr);
    if (n > 0 && n < sizeof(full) / sizeof(full[0])) {
      char narrow[MAX_PATH * 2];
      if (WideCharToMultiByte(CP_UTF8, 0, full, -1, narrow, (int)sizeof(narrow), nullptr, nullptr) > 0) path = narrow;
    }
  }

  if (FAILED(CoInitializeEx(nullptr, COINIT_MULTITHREADED))) { sendError("com"); return 1; }
  if (FAILED(MFStartup(MF_VERSION, MFSTARTUP_FULL))) { sendError("mfstartup"); return 1; }

  std::wstring wpath(path.begin(), path.end());
  IMFSourceReader* reader = nullptr;
  HRESULT hr = MFCreateSourceReaderFromURL(wpath.c_str(), nullptr, &reader);
  if (FAILED(hr) || !reader) {
    char msg[64];
    _snprintf_s(msg, sizeof(msg), _TRUNCATE, "open 0x%08lx", (unsigned long)hr);
    sendError(msg);
    logj("{\"error\":\"%s\"}", msg);
    return 1;
  }

  PROPVARIANT var; PropVariantInit(&var);
  LONGLONG dur100 = 0;
  if (SUCCEEDED(reader->GetPresentationAttribute((DWORD)MF_SOURCE_READER_MEDIASOURCE, MF_PD_DURATION, &var))) dur100 = var.uhVal.QuadPart;
  PropVariantClear(&var);

  unsigned short vw = 0, vh = 0; bool haveVideo = false;
  {
    IMFMediaType* t = nullptr; MFCreateMediaType(&t);
    t->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
    t->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_NV12);
    if (SUCCEEDED(reader->SetCurrentMediaType((DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, nullptr, t))) {
      IMFMediaType* cur = nullptr;
      if (SUCCEEDED(reader->GetCurrentMediaType((DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, &cur)) && cur) {
        UINT32 w = 0, h = 0;
        MFGetAttributeSize(cur, MF_MT_FRAME_SIZE, &w, &h);
        vw = (unsigned short)w; vh = (unsigned short)h; haveVideo = w && h;
        cur->Release();
      }
    }
    t->Release();
  }

  // Windows had no decoder for this video stream: take the compressed samples and
  // decode them with the bundled library. Windows stays the primary decoder.
  bool fbVideo = false; const char* fbVideoName = nullptr;
  if (!haveVideo) {
    IMFMediaType* nat = nullptr;
    if (SUCCEEDED(reader->GetNativeMediaType((DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, 0, &nat)) && nat) {
      GUID sub = GUID_NULL;
      nat->GetGUID(MF_MT_SUBTYPE, &sub);
      fbVideoName = fallbackNameFor(sub);
      UINT32 w = 0, h = 0;
      MFGetAttributeSize(nat, MF_MT_FRAME_SIZE, &w, &h);
      if (fbVideoName && w && h) {
        vw = (unsigned short)w; vh = (unsigned short)h;
        haveVideo = fbVideo = fb::openVideo(fbVideoName, (int)w, (int)h);
        if (fbVideo) logj("{\"fbVideoOpen\":\"%s\",\"w\":%u,\"h\":%u}", fbVideoName, (unsigned)w, (unsigned)h);
        else logj("{\"fbVideoOpen\":\"fail\",\"why\":\"%s\"}", fb::lastError());
      } else {
        logj("{\"fbVideoSubtype\":\"%08lx-%04x-%04x\",\"size\":%ux%u}",
             (unsigned long)sub.Data1, (unsigned)sub.Data2, (unsigned)sub.Data3, (unsigned)w, (unsigned)h);
      }
      nat->Release();
    }
  }

  bool haveAudio = false; unsigned short arate = 0, ach = 0, abits = 16;
  if (wantAudio) {
    IMFMediaType* t = nullptr; MFCreateMediaType(&t);
    t->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
    t->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_PCM);
    t->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, 16);
    if (SUCCEEDED(reader->SetCurrentMediaType((DWORD)MF_SOURCE_READER_FIRST_AUDIO_STREAM, nullptr, t))) {
      IMFMediaType* cur = nullptr;
      if (SUCCEEDED(reader->GetCurrentMediaType((DWORD)MF_SOURCE_READER_FIRST_AUDIO_STREAM, &cur)) && cur) {
        UINT32 r = 0, c = 0, b = 16;
        cur->GetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, &r);
        cur->GetUINT32(MF_MT_AUDIO_NUM_CHANNELS, &c);
        cur->GetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, &b);
        arate = (unsigned short)r; ach = (unsigned short)c; abits = (unsigned short)b;
        haveAudio = r && c;
        cur->Release();
      }
    }
    t->Release();
  }

  bool fbAudio = false;
  if (!haveAudio) {
    IMFMediaType* nat = nullptr;
    if (SUCCEEDED(reader->GetNativeMediaType((DWORD)MF_SOURCE_READER_FIRST_AUDIO_STREAM, 0, &nat)) && nat) {
      GUID sub = GUID_NULL;
      nat->GetGUID(MF_MT_SUBTYPE, &sub);
      const char* name = fallbackNameFor(sub);
      UINT32 r = 0, c = 0;
      nat->GetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, &r);
      nat->GetUINT32(MF_MT_AUDIO_NUM_CHANNELS, &c);
      if (name) {
        arate = (unsigned short)(r ? r : 48000); ach = (unsigned short)(c ? c : 2); abits = 16;
        haveAudio = fbAudio = fb::openAudio(name, (int)arate, (int)ach);
        if (fbAudio) {
          int rr = 0, cc = 0;
          fb::audioFormat(rr, cc);
          if (rr > 0 && cc > 0) { arate = (unsigned short)rr; ach = (unsigned short)cc; }
          logj("{\"fbAudioOpen\":\"%s\",\"rate\":%u,\"ch\":%u}", name, (unsigned)arate, (unsigned)ach);
        } else {
          logj("{\"fbAudioOpen\":\"fail\",\"why\":\"%s\"}", fb::lastError());
        }
      } else {
        logj("{\"fbAudioSubtype\":\"%08lx-%04x-%04x\",\"rate\":%u,\"ch\":%u}",
             (unsigned long)sub.Data1, (unsigned)sub.Data2, (unsigned)sub.Data3, (unsigned)r, (unsigned)c);
      }
      nat->Release();
    }
  }
  if (!haveVideo && !haveAudio) { sendError("no readable stream"); return 1; }

  if (startMs > 0) {
    PROPVARIANT pos; PropVariantInit(&pos);
    pos.vt = VT_I8; pos.hVal.QuadPart = (LONGLONG)startMs * 10000;
    reader->SetCurrentPosition(GUID_NULL, pos);
    PropVariantClear(&pos);
  }

  if (fbVideoName) logj("{\"fallbackVideo\":\"%s\",\"w\":%u,\"h\":%u}", fbVideoName, (unsigned)vw, (unsigned)vh);
  if (fbAudio) logj("{\"fallbackAudio\":\"on\",\"rate\":%u,\"ch\":%u}", (unsigned)arate, (unsigned)ach);

  char info[512];
  if (haveAudio) _snprintf_s(info, sizeof(info), _TRUNCATE,
    "{\"durationMs\":%u,\"width\":%u,\"height\":%u,\"fps\":0,\"audio\":{\"rate\":%u,\"channels\":%u,\"bits\":%u}}",
    ms(dur100), vw, vh, arate, ach, abits);
  else _snprintf_s(info, sizeof(info), _TRUNCATE,
    "{\"durationMs\":%u,\"width\":%u,\"height\":%u,\"fps\":0,\"audio\":null,\"audioUnavailable\":%s}", ms(dur100), vw, vh, wantAudio ? "true" : "false");
  sendInfo(info);
  logj("{\"info\":%s}", info);

  LARGE_INTEGER t0, freq; QueryPerformanceCounter(&t0); QueryPerformanceFrequency(&freq);
  unsigned int frames = 0, audioPackets = 0;
  // Start closed: the player tells the bridge when it wants data, so the decoder never races
  // ahead of the sink and the pipe is the only buffer.
  bool paused = true, done = false;

  while (!done) {
    for (const std::string& cmd : pollCommands()) {
      if (cmd == "pause") paused = true;
      else if (cmd == "play") paused = false;
      else if (cmd.rfind("seek ", 0) == 0) {
        PROPVARIANT pos; PropVariantInit(&pos);
        pos.vt = VT_I8; pos.hVal.QuadPart = (LONGLONG)atoll(cmd.c_str() + 5) * 10000;
        reader->SetCurrentPosition(GUID_NULL, pos);
        PropVariantClear(&pos);
        paused = false;
      } else if (cmd == "quit") {
        LARGE_INTEGER t1; QueryPerformanceCounter(&t1);
        sendEnd(frames, audioPackets, (unsigned int)((t1.QuadPart - t0.QuadPart) * 1000 / freq.QuadPart));
        return 0;
      }
    }
    if (paused) { Sleep(15); continue; }

    if (haveVideo) {
      DWORD flags = 0; LONGLONG ts = 0; IMFSample* sample = nullptr;
      HRESULT r = reader->ReadSample((DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, 0, nullptr, &flags, &ts, &sample);
      if (frames < 3) logj("{\"vread\":\"0x%08lx\",\"flags\":%lu,\"ts\":%lld,\"sample\":%d}", (unsigned long)r, (unsigned long)flags, (long long)ts, sample ? 1 : 0);
      if (SUCCEEDED(r) && (flags & MF_SOURCE_READERF_ENDOFSTREAM)) done = true;
      if (SUCCEEDED(r) && sample) {
        IMFMediaBuffer* buf = nullptr;
        if (SUCCEEDED(sample->ConvertToContiguousBuffer(&buf)) && buf) {
          BYTE* p = nullptr; DWORD len = 0;
          if (SUCCEEDED(buf->Lock(&p, nullptr, &len)) && p) {
            if (fbVideo) {
              std::vector<unsigned char> nv12; int64_t outPts = ms(ts); int dw = 0, dh = 0;
              if (fb::decodeVideo(p, (size_t)len, ms(ts), nv12, outPts, dw, dh) && dw && dh && !nv12.empty()) {
                sendVideo((unsigned int)outPts, (unsigned short)dw, (unsigned short)dh, nv12.data(), (unsigned int)nv12.size());
                frames++;
              }
            } else {
            // Media Foundation pads NV12 to a 16-row-aligned height, so the buffer is often
            // taller than the picture. Repack to exactly w*h*3/2 so the renderer's texture
            // layout never depends on the decoder's padding.
            const unsigned int tight = (unsigned int)vw * vh * 3 / 2;
            if (len == tight) {
              sendVideo(ms(ts), vw, vh, p, len);
            } else {
              unsigned int codedH = (unsigned int)((double)len * 2.0 / (3.0 * vw) + 0.5);
              if (vw && codedH >= vh && (codedH % 2) == 0 && (unsigned int)len >= (unsigned int)vw * codedH * 3 / 2) {
                std::vector<unsigned char> out(tight);
                const unsigned char* src = p;
                for (unsigned int y = 0; y < vh; ++y) memcpy(&out[(size_t)y * vw], src + (size_t)y * vw, vw);
                const unsigned char* uvSrc = src + (size_t)vw * codedH;
                memcpy(&out[(size_t)vw * vh], uvSrc, (size_t)vw * (vh / 2));
                sendVideo(ms(ts), vw, vh, out.data(), tight);
              } else {
                sendVideo(ms(ts), vw, vh, p, len);
              }
            }
            frames++;
            }
            buf->Unlock();
          }
          buf->Release();
        }
        sample->Release();
      }
    }

    if (haveAudio && !done) {
      DWORD flags = 0; LONGLONG ts = 0; IMFSample* sample = nullptr;
      HRESULT r = reader->ReadSample((DWORD)MF_SOURCE_READER_FIRST_AUDIO_STREAM, 0, nullptr, &flags, &ts, &sample);
      if (audioPackets < 3) logj("{\"aread\":\"0x%08lx\",\"flags\":%lu,\"ts\":%lld,\"sample\":%d}", (unsigned long)r, (unsigned long)flags, (long long)ts, sample ? 1 : 0);
      if (SUCCEEDED(r) && (flags & MF_SOURCE_READERF_ENDOFSTREAM)) done = true;
      if (SUCCEEDED(r) && sample) {
        IMFMediaBuffer* buf = nullptr;
        if (SUCCEEDED(sample->ConvertToContiguousBuffer(&buf)) && buf) {
          BYTE* p = nullptr; DWORD len = 0;
          if (SUCCEEDED(buf->Lock(&p, nullptr, &len)) && p) {
            if (fbAudio) {
              std::vector<unsigned char> pcm; int64_t outPts = ms(ts);
              if (fb::decodeAudio(p, (size_t)len, ms(ts), pcm, outPts) && !pcm.empty()) {
                sendAudio((unsigned int)outPts, arate, ach, abits, pcm.data(), (unsigned int)pcm.size());
                audioPackets++;
              } else if (audioPackets < 2) {
                logj("{\"fbAudioPkt\":%lu,\"why\":\"%s\"}", (unsigned long)len, fb::lastError());
              }
              buf->Unlock();
              buf->Release();
              sample->Release();
              continue;
            }
            sendAudio(ms(ts), arate, ach, abits, p, len);
            audioPackets++;
            buf->Unlock();
          }
          buf->Release();
        }
        sample->Release();
      }
    }
  }

  LARGE_INTEGER t1; QueryPerformanceCounter(&t1);
  unsigned int elapsed = (unsigned int)((t1.QuadPart - t0.QuadPart) * 1000 / freq.QuadPart);
  sendEnd(frames, audioPackets, elapsed);
  logj("{\"end\":{\"frames\":%u,\"audioPackets\":%u,\"elapsedMs\":%u}}", frames, audioPackets, elapsed);
  reader->Release();
  MFShutdown();
  CoUninitialize();
  return 0;
}
