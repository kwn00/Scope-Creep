// ktxenc: raw RGBA8 mip chain -> KTX2 (Basis Universal ETC1S / UASTC / XUASTC), plus a decoder for quality checks.
//
//   ktxenc enc <in.mips> <out.ktx2> <format> [key=value...]
//     format: etc1s | uastc | x4x4 | x5x5 | x6x6 | x8x6 | x8x8 ...
//     q=<n>        etc1s 1..255, xuastc 1..100 (DCT quality; 0 = no DCT)
//     effort=<n>   etc1s 0..6, uastc 0..4, xuastc 0..10
//     rdo=<f>      uastc lambda (0 = off)
//     srgb=0|1     sRGB data (perceptual metric + transfer function)
//     alpha=0|1    keep the alpha channel
//     w=r,g,b,a    channel weights (xuastc)
//     threads=<n>  (default 2)
//   ktxenc dec <in.ktx2> <out.mips>
//
// .mips = "MIPS" u32 levels, then per level u32 w, u32 h, w*h*4 bytes RGBA8.
// The Basis Universal sources come from the crates.io package basisu_c_sys (Apache-2.0), see build.sh.
#include "encoder/basisu_comp.h"
#include "encoder/basisu_enc.h"
#include "transcoder/basisu_transcoder.h"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <map>
#include <string>
#include <vector>
using namespace basisu;

static bool read_mips(const char* path, std::vector<image>& out) {
  FILE* f = fopen(path, "rb");
  if (!f) return false;
  char magic[4]; uint32_t n;
  if (fread(magic, 1, 4, f) != 4 || memcmp(magic, "MIPS", 4) || fread(&n, 4, 1, f) != 1) return false;
  for (uint32_t i = 0; i < n; i++) {
    uint32_t w, h;
    if (fread(&w, 4, 1, f) != 1 || fread(&h, 4, 1, f) != 1) return false;
    image im(w, h);
    if (fread(im.get_ptr(), 4, (size_t)w * h, f) != (size_t)w * h) return false;
    out.push_back(im);
  }
  fclose(f);
  return true;
}

static int encode(int argc, char** argv) {
  std::vector<image> mips;
  if (!read_mips(argv[2], mips)) { fprintf(stderr, "cannot read %s\n", argv[2]); return 1; }
  std::string fmt = argv[4];
  std::map<std::string, std::string> kv;
  for (int i = 5; i < argc; i++) { const char* e = strchr(argv[i], '='); if (e) kv[std::string(argv[i], e - argv[i])] = e + 1; }
  auto num = [&](const char* k, double d) { auto it = kv.find(k); return it == kv.end() ? d : atof(it->second.c_str()); };
  const bool srgb = num("srgb", 0) != 0, alpha = num("alpha", 0) != 0;
  const int threads = (int)num("threads", 2);
  job_pool jp(threads);
  basis_compressor_params p;
  p.m_pJob_pool = &jp;
  p.m_multithreading = threads > 1;
  p.m_source_images.push_back(mips[0]);
  if (mips.size() > 1) {
    basisu::vector<image> tail;
    for (size_t i = 1; i < mips.size(); i++) tail.push_back(mips[i]);
    p.m_source_mipmap_images.push_back(tail);
  }
  p.m_mip_gen = false;
  p.m_status_output = false;
  p.m_print_stats = false;
  p.m_compute_stats = false;
  p.m_create_ktx2_file = true;
  p.m_check_for_alpha = alpha;
  p.m_force_alpha = alpha;
  p.set_srgb_options(srgb);
  p.m_ktx2_zstd_supercompression_level = 20;
  if (fmt == "etc1s") {
    p.set_format_mode(basist::basis_tex_format::cETC1S);
    p.m_quality_level = (int)num("q", 192);
    p.m_etc1s_compression_level = (int)num("effort", 3);
    if (kv.count("endrdo")) p.m_endpoint_rdo_thresh = (float)num("endrdo", 1.5);
    if (kv.count("selrdo")) p.m_selector_rdo_thresh = (float)num("selrdo", 1.25);
  } else if (fmt == "uastc") {
    p.set_format_mode(basist::basis_tex_format::cUASTC_LDR_4x4);
    p.m_pack_uastc_ldr_4x4_flags = (uint32_t)num("effort", 2);
    p.m_ktx2_uastc_supercompression = basist::KTX2_SS_ZSTANDARD;
    const double rdo = num("rdo", 0);
    if (rdo > 0) { p.m_rdo_uastc_ldr_4x4 = true; p.m_rdo_uastc_ldr_4x4_quality_scalar = (float)rdo; p.m_rdo_uastc_ldr_4x4_dict_size = (int)num("dict", 4096); }
  } else {
    static const struct { const char* n; basist::basis_tex_format f; } T[] = {
      {"x4x4", basist::basis_tex_format::cXUASTC_LDR_4x4}, {"x5x4", basist::basis_tex_format::cXUASTC_LDR_5x4},
      {"x5x5", basist::basis_tex_format::cXUASTC_LDR_5x5}, {"x6x5", basist::basis_tex_format::cXUASTC_LDR_6x5},
      {"x6x6", basist::basis_tex_format::cXUASTC_LDR_6x6}, {"x8x5", basist::basis_tex_format::cXUASTC_LDR_8x5},
      {"x8x6", basist::basis_tex_format::cXUASTC_LDR_8x6}, {"x8x8", basist::basis_tex_format::cXUASTC_LDR_8x8}};
    bool ok = false;
    for (auto& t : T) if (fmt == t.n) { p.set_format_mode(t.f); ok = true; }
    if (!ok) { fprintf(stderr, "unknown format %s\n", fmt.c_str()); return 1; }
    const int q = (int)num("q", 75);
    p.m_xuastc_ldr_effort_level = (int)num("effort", 5);
    if (q > 0) { p.m_xuastc_ldr_use_dct = true; p.m_quality_level = q; }
    p.m_xuastc_ldr_use_lossy_supercompression = num("lossy", 1) != 0;
    p.m_xuastc_ldr_syntax = (int)num("syntax", (int)basist::astc_ldr_t::xuastc_ldr_syntax::cFullZStd);
    p.set_ldr_srgb_channel_weights(srgb);
    if (kv.count("w")) { unsigned a, b, c, d; if (sscanf(kv["w"].c_str(), "%u,%u,%u,%u", &a, &b, &c, &d) == 4) { p.m_ldr_channel_weights[0] = a; p.m_ldr_channel_weights[1] = b; p.m_ldr_channel_weights[2] = c; p.m_ldr_channel_weights[3] = d; } }
  }
  basis_compressor c;
  if (!c.init(p)) { fprintf(stderr, "init failed\n"); return 1; }
  const auto r = c.process();
  if (r != basis_compressor::cECSuccess) { fprintf(stderr, "encode failed %d\n", (int)r); return 1; }
  const uint8_vec& o = c.get_output_ktx2_file();
  FILE* f = fopen(argv[3], "wb");
  if (!f || fwrite(o.data(), 1, o.size(), f) != o.size()) { fprintf(stderr, "write failed\n"); return 1; }
  fclose(f);
  return 0;
}

static int decode(char** argv) {
  uint8_vec d;
  if (!read_file_to_vec(argv[2], d)) return 1;
  basist::ktx2_transcoder t;
  if (!t.init(d.data(), (uint32_t)d.size()) || !t.start_transcoding()) return 1;
  FILE* f = fopen(argv[3], "wb");
  uint32_t n = t.get_levels();
  fwrite("MIPS", 1, 4, f); fwrite(&n, 4, 1, f);
  for (uint32_t i = 0; i < n; i++) {
    basist::ktx2_image_level_info li;
    t.get_image_level_info(li, i, 0, 0);
    std::vector<uint32_t> px((size_t)li.m_orig_width * li.m_orig_height);
    if (!t.transcode_image_level(i, 0, 0, px.data(), (uint32_t)px.size(), basist::transcoder_texture_format::cTFRGBA32, 0, li.m_orig_width, li.m_orig_height)) return 1;
    fwrite(&li.m_orig_width, 4, 1, f); fwrite(&li.m_orig_height, 4, 1, f);
    fwrite(px.data(), 4, px.size(), f);
  }
  fclose(f);
  return 0;
}

int main(int argc, char** argv) {
  if (argc >= 5 && !strcmp(argv[1], "enc")) { basisu_encoder_init(); return encode(argc, argv); }
  if (argc >= 4 && !strcmp(argv[1], "dec")) { basist::basisu_transcoder_init(); return decode(argv); }
  fprintf(stderr, "usage: ktxenc enc|dec ... (see ktxenc.cpp)\n");
  return 2;
}
