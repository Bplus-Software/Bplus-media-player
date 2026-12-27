// Media Foundation capability probe for the B+ Media Player (Windows) edition.
// Answers, on a real Windows machine: which decoder MFTs exist for H.264 and AAC,
// whether an MP4 can be demuxed and decoded to frames/PCM, and whether seeking works.
// Prints one JSON object per line. No network, no install, synthetic input only.
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mferror.h>
#include <stdio.h>
#include <string>
#include <vector>

#pragma comment(lib, "mfplat.lib")
#pragma comment(lib, "mfreadwrite.lib")
#pragma comment(lib, "mfuuid.lib")
#pragma comment(lib, "ole32.lib")

static void jline(const char* k, const std::string& v) { printf("{\"%s\":%s}\n", k, v.c_str()); fflush(stdout); }
static void jkv(const char* k, const std::string& v) { printf("{\"%s\":\"%s\"}\n", k, v.c_str()); fflush(stdout); }

static std::string jsonEsc(const std::wstring& w) {
  std::string s;
  for (wchar_t c : w) {
    if (c == '"' || c == '\\') { s += '\\'; s += (char)c; }
    else if (c < 32 || c > 126) { char b[8]; sprintf(b, "\\u%04x", (unsigned)c); s += b; }
    else s += (char)c;
  }
  return s;
}

static std::string jsonEscA(const std::string& in) {
  std::string s;
  for (unsigned char c : in) {
    if (c == '"' || c == '\\') { s += '\\'; s += (char)c; }
    else if (c < 32 || c > 126) { char b[8]; sprintf(b, "\\u%04x", c); s += b; }
    else s += (char)c;
  }
  return s;
}

static int countMFTs(const GUID& category, const GUID& subtype, const char* tag) {
  MFT_REGISTER_TYPE_INFO in = { MFMediaType_Video, subtype };
  if (category == MFT_CATEGORY_AUDIO_DECODER) { in.guidMajorType = MFMediaType_Audio; }
  IMFActivate** acts = nullptr; UINT32 n = 0;
  HRESULT hr = MFTEnumEx(category, MFT_ENUM_FLAG_ALL | MFT_ENUM_FLAG_SORTANDFILTER, &in, nullptr, &acts, &n);
  if (FAILED(hr)) { printf("{\"%s_count\":-1,\"hr\":\"0x%08lx\"}\n", tag, (unsigned long)hr); return -1; }
  printf("{\"%s_count\":%u}\n", tag, n);
  for (UINT32 i = 0; i < n; ++i) {
    LPWSTR name = nullptr; UINT32 len = 0;
    if (SUCCEEDED(acts[i]->GetAllocatedString(MFT_FRIENDLY_NAME_Attribute, &name, &len)) && name) {
      printf("{\"%s_name\":\"%s\"}\n", tag, jsonEsc(std::wstring(name, len)).c_str());
      CoTaskMemFree(name);
    }
    if (acts[i]) acts[i]->Release();
  }
  CoTaskMemFree(acts);
  return (int)n;
}

static double hundredNsToSec(LONGLONG t) { return t < 0 ? -1.0 : (double)t / 1e7; }

int main(int argc, char** argv) {
  if (argc < 2) { fprintf(stderr, "usage: probe.exe <file.mp4>\n"); return 2; }
  std::string path = argv[1];
  CoInitializeEx(nullptr, COINIT_MULTITHREADED);
  HRESULT hr = MFStartup(MF_VERSION, MFSTARTUP_FULL);
  if (FAILED(hr)) { printf("{\"mfstartup\":\"0x%08lx\"}\n", (unsigned long)hr); return 1; }
  jkv("mfstartup", "ok");

  wchar_t mod[MAX_PATH]; DWORD n = GetModuleFileNameW(nullptr, mod, MAX_PATH);
  jkv("probe_exe", jsonEsc(std::wstring(mod, n)));
  {
    OSVERSIONINFOW vi{}; vi.dwOSVersionInfoSize = sizeof(vi);
    // RtlGetVersion is the only reliable source on modern Windows without a manifest.
    typedef LONG(WINAPI* RtlGetVersionFn)(PRTL_OSVERSIONINFOW);
    HMODULE nt = GetModuleHandleW(L"ntdll.dll");
    auto fn = (RtlGetVersionFn)GetProcAddress(nt, "RtlGetVersion");
    if (fn && fn((PRTL_OSVERSIONINFOW)&vi) == 0) printf("{\"os_version\":\"%lu.%lu.%lu\"}\n", vi.dwMajorVersion, vi.dwMinorVersion, vi.dwBuildNumber);
  }

  countMFTs(MFT_CATEGORY_VIDEO_DECODER, MFVideoFormat_H264, "h264_video_decoder");
  countMFTs(MFT_CATEGORY_AUDIO_DECODER, MFAudioFormat_AAC, "aac_audio_decoder");
  countMFTs(MFT_CATEGORY_VIDEO_DECODER, MFVideoFormat_HEVC, "hevc_video_decoder");

  std::wstring wpath(path.begin(), path.end());
  IMFSourceReader* reader = nullptr;
  hr = MFCreateSourceReaderFromURL(wpath.c_str(), nullptr, &reader);
  printf("{\"open_mp4\":\"0x%08lx\"}\n", (unsigned long)hr);
  if (FAILED(hr) || !reader) { MFShutdown(); CoUninitialize(); return 1; }

  PROPVARIANT dur{}; PropVariantInit(&dur);
  LONGLONG total = 0;
  if (SUCCEEDED(reader->GetPresentationAttribute((DWORD)MF_SOURCE_READER_MEDIASOURCE, MF_PD_DURATION, &dur)) && dur.vt == VT_UI8)
    total = (LONGLONG)dur.uhVal.QuadPart;
  printf("{\"duration_s\":%.3f}\n", hundredNsToSec(total));

  // Video: decode to NV12 (what a real bridge would hand to the renderer)
  IMFMediaType* vt = nullptr; MFCreateMediaType(&vt);
  vt->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
  vt->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_NV12);
  HRESULT vhr = reader->SetCurrentMediaType((DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, nullptr, vt);
  printf("{\"video_output_nv12\":\"0x%08lx\"}\n", (unsigned long)vhr);
  vt->Release();

  int frames = 0; LONGLONG firstTs = -1, lastTs = -1; double firstW = 0, firstH = 0;
  for (int guard = 0; guard < 100000; ++guard) {
    DWORD flags = 0; LONGLONG ts = 0; IMFSample* s = nullptr;
    hr = reader->ReadSample((DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, 0, nullptr, &flags, &ts, &s);
    if (FAILED(hr)) { printf("{\"video_read_hr\":\"0x%08lx\"}\n", (unsigned long)hr); break; }
    if (flags & MF_SOURCE_READERF_ENDOFSTREAM) break;
    if (s) {
      if (frames == 0) {
        IMFMediaType* cur = nullptr;
        if (SUCCEEDED(reader->GetCurrentMediaType((DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, &cur)) && cur) {
          UINT32 w = 0, h = 0; MFGetAttributeSize(cur, MF_MT_FRAME_SIZE, &w, &h); firstW = w; firstH = h; cur->Release();
        }
      }
      ++frames; if (firstTs < 0) firstTs = ts; lastTs = ts; s->Release();
    }
  }
  printf("{\"video_frames\":%d,\"video_first_ts_s\":%.3f,\"video_last_ts_s\":%.3f,\"video_width\":%.0f,\"video_height\":%.0f}\n",
         frames, hundredNsToSec(firstTs), hundredNsToSec(lastTs), firstW, firstH);

  // Seek to 5s and read one frame
  PROPVARIANT sp{}; sp.vt = VT_I8; sp.hVal.QuadPart = 5 * 10000000LL;
  HRESULT shr = reader->SetCurrentPosition(GUID_NULL, sp);
  DWORD sflags = 0; LONGLONG sts = 0; IMFSample* ss = nullptr;
  HRESULT rhr = FAILED(shr) ? shr : reader->ReadSample((DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, 0, nullptr, &sflags, &sts, &ss);
  printf("{\"seek5_set\":\"0x%08lx\",\"seek5_read\":\"0x%08lx\",\"seek5_ts_s\":%.3f}\n", (unsigned long)shr, (unsigned long)rhr, hundredNsToSec(sts));
  if (ss) ss->Release();

  // Audio: decode to PCM
  IMFMediaType* at = nullptr; MFCreateMediaType(&at);
  at->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
  at->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_PCM);
  HRESULT ahr = reader->SetCurrentMediaType((DWORD)MF_SOURCE_READER_FIRST_AUDIO_STREAM, nullptr, at);
  printf("{\"audio_output_pcm\":\"0x%08lx\"}\n", (unsigned long)ahr);
  at->Release();
  PROPVARIANT start{}; start.vt = VT_I8; start.hVal.QuadPart = 0;
  reader->SetCurrentPosition(GUID_NULL, start);
  long long bytes = 0; int packets = 0; DWORD rate = 0, ch = 0;
  for (int guard = 0; guard < 200000; ++guard) {
    DWORD flags = 0; LONGLONG ts = 0; IMFSample* s = nullptr;
    HRESULT r = reader->ReadSample((DWORD)MF_SOURCE_READER_FIRST_AUDIO_STREAM, 0, nullptr, &flags, &ts, &s);
    if (FAILED(r)) { printf("{\"audio_read_hr\":\"0x%08lx\"}\n", (unsigned long)r); break; }
    if (flags & MF_SOURCE_READERF_ENDOFSTREAM) break;
    if (s) {
      DWORD len = 0; if (SUCCEEDED(s->ConvertToContiguousBuffer(nullptr))) {}
      IMFMediaBuffer* buf = nullptr;
      if (SUCCEEDED(s->GetBufferByIndex(0, &buf)) && buf) { BYTE* p = nullptr; DWORD cb = 0; if (SUCCEEDED(buf->Lock(&p, nullptr, &cb))) { bytes += cb; buf->Unlock(); } buf->Release(); }
      if (!packets) {
        IMFMediaType* cur = nullptr;
        if (SUCCEEDED(reader->GetCurrentMediaType((DWORD)MF_SOURCE_READER_FIRST_AUDIO_STREAM, &cur)) && cur) {
          cur->GetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, &rate); cur->GetUINT32(MF_MT_AUDIO_NUM_CHANNELS, &ch); cur->Release();
        }
      }
      ++packets; s->Release();
    }
  }
  printf("{\"audio_packets\":%d,\"audio_pcm_bytes\":%lld,\"audio_rate\":%lu,\"audio_channels\":%lu}\n", packets, bytes, (unsigned long)rate, (unsigned long)ch);
  if (rate && ch) printf("{\"audio_seconds\":%.3f}\n", (double)bytes / (double)(rate * ch * 2));

  reader->Release();
  MFShutdown();
  CoUninitialize();
  printf("{\"probe\":\"done\"}\n");
  return 0;
}
