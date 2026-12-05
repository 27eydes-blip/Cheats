# Gleyde Sentinel — Detection report (Phase 2A)

Generated from `tools/baseline.py` comparisons recorded 2026-12-04T08:36:26Z on Linux-6.18.44-fc-v1252-x86_64-with-glibc2.39, Python 3.13.18, 4 CPUs. Baseline recorded 2026-12-04T07:31:02Z with the Phase 1.5 scanner. Clean corpus: system binaries and libraries, site-packages, Sentinel's own source (see `sentinel/ruleset/corpus.py`). Only EICAR and harmless synthetic fixtures were used; no malware was downloaded or run.

## Rulesets

### Default promoted set

Version `a326d1d133c67901`, synced 2026-12-04T07:37:26Z, FP-checked 2026-12-04T07:40:10Z, promoted 2026-12-04T07:44:32Z.

| Source | Commit | Licence | Files compiled | Broken | Excluded by licence | Rules | High | Suspicious | Info | Disabled |
|---|---|---|---|---|---|---|---|---|---|---|
| reversinglabs | `e0a0be54aa1e` | MIT | 310 | 0 | 0 | 1240 | 307 | 1 | 932 | 0 |
| signature-base | `a09dc48ba407` | DRL-1.1 | 742 | 0 | 13 | 5559 | 3062 | 690 | 1806 | 1 |
| **total** | | | | | | **6799** | 3369 | 691 | 2738 | 1 |

Type groups (rules that only run on files with that magic): pe 3,698, elf 78, any 2,979, zip 24, rtf 9, pdf 2, ole 8.

**False-positive check**: 6799 rules over 7081 clean files (packages 3000, project 77, system 4004) in 4.65 s; read errors 0, timeouts 0.

"Clean files hit" counts files matched by any of the source's rules **before** the gate disabled them (with the default limit of 0 hits, every rule that hit a clean file is now disabled).

| Source | Rules tested | Disabled | Rule FP rate | Clean files hit (before gate) | File FP rate (before gate) |
|---|---|---|---|---|---|
| reversinglabs | 1240 | 0 | 0.00% | 0 | 0.000% |
| signature-base | 5559 | 1 | 0.02% | 1 | 0.014% |

**Disabled rules (1)**:

| Rule | Clean files hit | Example evidence |
|---|---|---|
| `signature-base/yara/apt_fvey_shadowbroker_dec16.yar:FVEY_ShadowBroker_Auct_Dez16_Strings` | 1 | `/usr/local/lib/python3.13/dist-packages/pydantic_core/_pydantic_core.cpython-313-x86_64-linux-gnu.so` |

### All four sources (for comparison; not the default)

Version `af10f8bb8fdbcf6b`, synced 2026-12-04T07:37:21Z, FP-checked 2026-12-04T07:45:22Z, promoted 2026-12-04T07:59:12Z.

| Source | Commit | Licence | Files compiled | Broken | Excluded by licence | Rules | High | Suspicious | Info | Disabled |
|---|---|---|---|---|---|---|---|---|---|---|
| elastic | `9a9c7ecd67fe` | Elastic-2.0 | 1062 | 0 | 0 | 3080 | 1294 | 1626 | 160 | 0 |
| reversinglabs | `e0a0be54aa1e` | MIT | 310 | 0 | 0 | 1240 | 307 | 1 | 932 | 0 |
| signature-base | `a09dc48ba407` | DRL-1.1 | 742 | 0 | 13 | 5559 | 3062 | 690 | 1806 | 1 |
| yara-rules | `0f93570194a8` | GPL | 479 | 8 | 0 | 12748 | 2333 | 2080 | 8253 | 82 |
| **total** | | | | | | **22627** | 6996 | 4397 | 11151 | 83 |

Type groups (rules that only run on files with that magic): any 10,104, pe 12,306, elf 85, zip 28, rtf 10, pdf 2, ole 10.

**False-positive check**: 22627 rules over 20397 clean files (packages 7645, project 77, system 12675) in 304.33 s; read errors 0, timeouts 0.

"Clean files hit" counts files matched by any of the source's rules **before** the gate disabled them (with the default limit of 0 hits, every rule that hit a clean file is now disabled).

| Source | Rules tested | Disabled | Rule FP rate | Clean files hit (before gate) | File FP rate (before gate) |
|---|---|---|---|---|---|
| elastic | 3080 | 0 | 0.00% | 0 | 0.000% |
| reversinglabs | 1240 | 0 | 0.00% | 0 | 0.000% |
| signature-base | 5559 | 1 | 0.02% | 1 | 0.005% |
| yara-rules | 12748 | 82 | 0.64% | 20372 | 99.877% |

**Disabled rules (83)**:

| Rule | Clean files hit | Example evidence |
|---|---|---|
| `signature-base/yara/apt_fvey_shadowbroker_dec16.yar:FVEY_ShadowBroker_Auct_Dez16_Strings` | 1 | `/usr/local/lib/python3.13/dist-packages/pydantic_core/_pydantic_core.cpython-313-x86_64-linux-gnu.so` |
| `yara-rules/antidebug_antivm/antidebug_antivm.yar:ThreadControl__Context` | 1 | `/usr/lib/x86_64-linux-gnu/libopenal.so.1.23.1` |
| `yara-rules/antidebug_antivm/antidebug_antivm.yar:antisb_threatExpert` | 1 | `/usr/bin/asan_symbolize-18` |
| `yara-rules/antidebug_antivm/antidebug_antivm.yar:vmdetect` | 25 | `/usr/bin/X0tigervnc` |
| `yara-rules/capabilities/capabilities.yar:Str_Win32_Winsock2_Library` | 1 | `/usr/local/lib/python3.13/dist-packages/yara.cpython-313-x86_64-linux-gnu.so` |
| `yara-rules/capabilities/capabilities.yar:cred_ff` | 15 | `/usr/bin/certutil` |
| `yara-rules/capabilities/capabilities.yar:ldpreload` | 130 | `/usr/bin/Xvfb` |
| `yara-rules/capabilities/capabilities.yar:network_smtp_raw` | 7 | `/usr/bin/perlbug` |
| `yara-rules/capabilities/capabilities.yar:network_tcp_listen` | 1 | `/usr/local/lib/python3.13/dist-packages/yara.cpython-313-x86_64-linux-gnu.so` |
| `yara-rules/capabilities/capabilities.yar:network_tcp_socket` | 1 | `/usr/local/lib/python3.13/dist-packages/yara.cpython-313-x86_64-linux-gnu.so` |
| `yara-rules/capabilities/capabilities.yar:spreading_file` | 2 | `/usr/lib/file/magic.mgc` |
| `yara-rules/capabilities/capabilities.yar:win_mutex` | 10 | `/usr/bin/ffplay` |
| `yara-rules/capabilities/capabilities.yar:win_registry` | 1 | `/usr/lib/libreoffice/share/basic/ImportWizard/API.xba` |
| `yara-rules/crypto/crypto_signatures.yar:BASE64_table` | 97 | `/usr/bin/age` |
| `yara-rules/crypto/crypto_signatures.yar:BLOWFISH_Constants` | 19 | `/usr/bin/age` |
| `yara-rules/crypto/crypto_signatures.yar:Big_Numbers0` | 311 | `/usr/bin/age` |
| `yara-rules/crypto/crypto_signatures.yar:Big_Numbers1` | 176 | `/usr/bin/crlutil` |
| `yara-rules/crypto/crypto_signatures.yar:Big_Numbers2` | 39 | `/usr/bin/gdb` |
| `yara-rules/crypto/crypto_signatures.yar:Big_Numbers3` | 106 | `/usr/bin/age` |
| `yara-rules/crypto/crypto_signatures.yar:Big_Numbers4` | 40 | `/usr/bin/gdb` |
| `yara-rules/crypto/crypto_signatures.yar:Big_Numbers5` | 23 | `/usr/bin/age` |
| `yara-rules/crypto/crypto_signatures.yar:CRC16_table` | 17 | `/usr/bin/python3.11` |
| `yara-rules/crypto/crypto_signatures.yar:CRC32_poly_Constant` | 95 | `/usr/bin/containerd-shim-runc-v2` |
| `yara-rules/crypto/crypto_signatures.yar:CRC32_table` | 75 | `/usr/bin/gdb` |
| `yara-rules/crypto/crypto_signatures.yar:CRC32b_poly_Constant` | 14 | `/usr/bin/cksum` |
| `yara-rules/crypto/crypto_signatures.yar:CRC32c_poly_Constant` | 30 | `/usr/bin/containerd-shim-runc-v2` |
| `yara-rules/crypto/crypto_signatures.yar:Chacha_128_constant` | 1 | `/usr/lib/x86_64-linux-gnu/libgcrypt.so.20.4.3` |
| `yara-rules/crypto/crypto_signatures.yar:Chacha_256_constant` | 20 | `/usr/bin/age` |
| `yara-rules/crypto/crypto_signatures.yar:DES_Long` | 5 | `/usr/lib/x86_64-linux-gnu/libcrypto.a` |
| `yara-rules/crypto/crypto_signatures.yar:DES_sbox` | 2 | `/usr/lib/x86_64-linux-gnu/libgcrypt.so.20.4.3` |
| `yara-rules/crypto/crypto_signatures.yar:MD5_Constants` | 77 | `/usr/bin/age` |
| `yara-rules/crypto/crypto_signatures.yar:OpenSSL_DSA` | 3 | `/usr/lib/x86_64-linux-gnu/libcrypto.a` |
| `yara-rules/crypto/crypto_signatures.yar:Prime_Constants_long` | 1 | `/usr/lib/x86_64-linux-gnu/libmbedcrypto.so.2.28.8` |
| `yara-rules/crypto/crypto_signatures.yar:RIPEMD160_Constants` | 76 | `/usr/bin/age` |
| `yara-rules/crypto/crypto_signatures.yar:RijnDael_AES` | 9 | `/usr/bin/age` |
| `yara-rules/crypto/crypto_signatures.yar:RijnDael_AES_CHAR` | 26 | `/usr/bin/age` |
| `yara-rules/crypto/crypto_signatures.yar:SHA1_Constants` | 76 | `/usr/bin/age` |
| `yara-rules/crypto/crypto_signatures.yar:SHA2_BLAKE2_IVs` | 76 | `/usr/bin/age` |
| `yara-rules/crypto/crypto_signatures.yar:SHA3_constants` | 23 | `/usr/bin/containerd-shim-runc-v2` |
| `yara-rules/crypto/crypto_signatures.yar:SHA512_Constants` | 37 | `/usr/bin/age` |
| `yara-rules/crypto/crypto_signatures.yar:SipHash_big_endian_constants` | 44 | `/usr/bin/perl` |
| `yara-rules/crypto/crypto_signatures.yar:TEAN` | 3 | `/usr/lib/x86_64-linux-gnu/libavutil.so.58.29.100` |
| `yara-rules/crypto/crypto_signatures.yar:WHIRLPOOL_Constants` | 8 | `/usr/bin/php8.3` |
| `yara-rules/crypto/crypto_signatures.yar:ecc_order` | 6 | `/usr/bin/git-lfs` |
| `yara-rules/email/attachment.yar:without_attachments` | 17 | `/usr/bin/bashbug` |
| `yara-rules/email/image.yar:without_images` | 19 | `/usr/bin/bashbug` |
| `yara-rules/email/urls.yar:with_urls` | 7 | `/usr/bin/bashbug` |
| `yara-rules/email/urls.yar:without_urls` | 12 | `/usr/bin/rsaperf` |
| `yara-rules/maldocs/Maldoc_PDF.yar:header_evasion` | 2 | `/usr/local/lib/python3.13/dist-packages/pptx/templates/docx-icon.emf` |
| `yara-rules/maldocs/Maldoc_PDF.yar:possible_exploit` | 1 | `/usr/local/lib/python3.13/dist-packages/pygments/lexers/actionscript.py` |
| `yara-rules/maldocs/Maldoc_PowerPointMouse.yar:powershell` | 35 | `/usr/bin/age` |
| `yara-rules/maldocs/Maldoc_PowerPointMouse.yar:ppaction` | 6 | `/usr/lib/libreoffice/program/libooxlo.so` |
| `yara-rules/maldocs/maldoc_somerules.yar:maldoc_getEIP_method_1` | 105 | `/usr/bin/Xvfb` |
| `yara-rules/maldocs/maldoc_somerules.yar:maldoc_indirect_function_call_3` | 1 | `/usr/lib/x86_64-linux-gnu/libopenal.so.1.23.1` |
| `yara-rules/malware/MALW_LURK0.yar:SharedStrings` | 2 | `/usr/lib/jvm/java-21-openjdk-amd64/lib/server/classes.jsa` |
| `yara-rules/malware/MALW_Magento_suspicious.yar:php_obf_malfunctions` | 1 | `/usr/local/lib/python3.13/dist-packages/reportlab/lib/utils.py` |
| `yara-rules/malware/MALW_Magento_suspicious.yar:php_uname` | 1 | `/usr/lib/php/20230831/build/run-tests.php` |
| `yara-rules/malware/MALW_Mailers.yar:PM_Email_Sent_By_PHP_Script` | 7 | `/usr/bin/php8.3` |
| `yara-rules/malware/MALW_Miscelanea.yar:spyeye` | 38 | `/usr/bin/x86_64-linux-gnu-ld.bfd` |
| `yara-rules/malware/MALW_Miscelanea.yar:spyeye_plugins` | 1 | `/usr/local/lib/python3.13/dist-packages/uvicorn/server.py` |
| `yara-rules/malware/MALW_Miscelanea_Linux.yar:rootkit` | 23 | `/usr/lib/x86_64-linux-gnu/perl/5.38.2/bits/syscall.ph` |
| `yara-rules/malware/MALW_Rooter.yar:Rooter` | 10 | `/usr/lib/llvm-18/bin/lld` |
| `yara-rules/malware/MALW_Rooter.yar:RooterStrings` | 10 | `/usr/lib/llvm-18/bin/lld` |
| `yara-rules/malware/MALW_Sqlite.yar:with_sqlite` | 4 | `/usr/lib/file/magic.mgc` |
| `yara-rules/malware/RAT_Cerberus.yar:Cerberus` | 1 | `/usr/local/lib/python3.13/dist-packages/onnxruntime/ThirdPartyNotices.txt` |
| `yara-rules/malware/RAT_PoetRATPython.yar:PoetRat_Python` | 30 | `/usr/bin/age` |
| `yara-rules/packers/Javascript_exploit_and_obfuscation.yar:possible_includes_base64_packed_functions` | 143 | `/usr/bin/age` |
| `yara-rules/packers/packer.yar:Borland` | 24 | `/usr/bin/cmake` |
| `yara-rules/packers/packer_compiler_signatures.yar:IsSuspicious` | 183 | `/usr/bin/lcf` |
| `yara-rules/utils/base64.yar:contains_base64` | 18344 | `/usr/bin/2to3-3.11` |
| `yara-rules/utils/domain.yar:domain` | 20372 | `/usr/bin/2to3-3.11` |
| `yara-rules/utils/ip.yar:IP` | 4382 | `/usr/bin/X0tigervnc` |
| `yara-rules/utils/magic.yar:maldoc_OLE_file_magic_number` | 17 | `/usr/lib/file/magic.mgc` |
| `yara-rules/utils/suspicious_strings.yar:Antivirus` | 2 | `/usr/bin/vim.basic` |
| `yara-rules/utils/suspicious_strings.yar:Browsers` | 2 | `/usr/bin/nss-dbtest` |
| `yara-rules/utils/suspicious_strings.yar:Dropper_Strings` | 2 | `/usr/bin/modutil` |
| `yara-rules/utils/suspicious_strings.yar:Misc_Suspicious_Strings` | 350 | `/usr/bin/aclocal-1.16` |
| `yara-rules/utils/suspicious_strings.yar:Qemu_Detection` | 29 | `/usr/bin/X0tigervnc` |
| `yara-rules/utils/suspicious_strings.yar:RE_Tools` | 3 | `/usr/lib/postgresql/16/lib/bitcode/postgres/catalog/pg_shdepend.bc` |
| `yara-rules/utils/suspicious_strings.yar:System_Tools` | 7 | `/usr/lib/libreoffice/share/basic/Access2Base/CommandBarControl.xba` |
| `yara-rules/utils/suspicious_strings.yar:VMWare_Detection` | 21 | `/usr/bin/X0tigervnc` |
| `yara-rules/utils/suspicious_strings.yar:VirtualBox_Detection` | 5 | `/usr/bin/stat` |
| `yara-rules/utils/url.yar:url` | 5322 | `/usr/bin/[` |

## Scan time, cache and false positives on the clean corpus

| Configuration | Files | Cold scan | vs baseline | Flagged | Would quarantine | Errors | Warm rerun | Cache hit rate |
|---|---|---|---|---|---|---|---|---|
| Baseline (Phase 1.5 scanner, starter rules, first 1 MB only) | 7074 | 21.251 s | 1.00x | 177 | 0 | 0 | - | - |
| default sources (signature-base + ReversingLabs) | 7100 | 9.744 s | 0.46x | 178 | 0 | 0 | 0.21 s | 99.99% |
| all four sources (opt-in GPL / Elastic included) | 7100 | 30.106 s | 1.42x | 178 | 0 | 0 | 0.146 s | 99.99% |

"Flagged" = score > 0. "Would quarantine" = score ≥ threshold (70). Warm rerun = same corpus again with the incremental cache.

## Review fixtures: before / after

**`setup.exe`**

- Before (60, quarantine no): [+25] high entropy 8.00 bits/byte (packed, encrypted or obfuscated?); [+20] PE/DOS executable modified 0.0 days ago (within 7d); [+15] executable in an unusual location (tmp)
- After, default sources (signature-base + ReversingLabs) (60, quarantine no): [+25] high entropy 8.00 bits/byte (packed, encrypted or obfuscated?); [+20] PE/DOS executable modified 0.0 days ago (within 7d); [+15] executable in an unusual location (tmp)
- After, all four sources (opt-in GPL / Elastic included) (60, quarantine no): [+25] high entropy 8.00 bits/byte (packed, encrypted or obfuscated?); [+20] PE/DOS executable modified 0.0 days ago (within 7d); [+15] executable in an unusual location (tmp); [+0] YARA [INFO] HasModified_DOS_Message (yara-rules): DOS Message Check; [+0] YARA [INFO] IsBeyondImageSize (yara-rules): Data Beyond ImageSize Check; [+0] YARA [INFO] IsDLL (yara-rules): rule matched; [+0] YARA [INFO] IsPacked (yara-rules): Entropy Check

**`notes.txt.sh`**

- Before (35, quarantine no): [+20] .sh file modified 0.0 days ago (within 7d); [+15] executable in an unusual location (tmp)
- After, default sources (signature-base + ReversingLabs) (35, quarantine no): [+20] .sh file modified 0.0 days ago (within 7d); [+15] executable in an unusual location (tmp)
- After, all four sources (opt-in GPL / Elastic included) (35, quarantine no): [+20] .sh file modified 0.0 days ago (within 7d); [+15] executable in an unusual location (tmp)

All other fixture score changes vs baseline:

- default sources (signature-base + ReversingLabs): `invoice.pdf.exe` 95 → 100 (quarantine True → True)
- all four sources (opt-in GPL / Elastic included): `invoice.pdf.exe` 95 → 100 (quarantine True → True)

## Detection matrix (tests/test_detection_matrix.py)

A synthetic community ruleset (one HIGH, one SUSPICIOUS, one INFORMATIONAL rule and one rule per file-type route, each gated on that type's magic bytes) is promoted with type groups and run through the same scanner as `sentinel scan`, in-process, in the worker pool, and without type groups; all three must agree.

| Fixture | Must produce | Quarantine |
|---|---|---|
| `bundle.zip` | `archive:yara:MAL_Matrix_Family` | yes |
| `eicar.com` | `eicar` | yes |
| `eicar.txt.gz` | `archive:eicar` | yes |
| `eicar_in.zip` | `archive:eicar` | yes |
| `invoice.pdf` | `type_mismatch` | yes |
| `letter.docm` | `office_macros` | no |
| `mail.zip` | `archive:double_extension` | no |
| `route_elf.bin` | `yara:MAL_Matrix_Route_Elf` | yes |
| `route_macho.bin` | `yara:MAL_Matrix_Route_Macho` | yes |
| `route_ole.bin` | `yara:MAL_Matrix_Route_Ole` | yes |
| `route_pdf.bin` | `yara:MAL_Matrix_Route_Pdf` | yes |
| `route_pe.bin` | `yara:MAL_Matrix_Route_Pe` | yes |
| `route_rtf.bin` | `yara:MAL_Matrix_Route_Rtf` | yes |
| `route_script.sh` | `yara:MAL_Matrix_Family` | yes |
| `route_zip.bin` | `yara:MAL_Matrix_Route_Zip` | yes |
| `tier_high.txt` | `yara:MAL_Matrix_Family` | yes |
| `tier_info.txt` | `yara:PUA_Matrix_Tool` | no |
| `tier_suspicious_alone.txt` | `yara:SUSP_Matrix_Marker` | no |
| `tier_suspicious_plus_signal.jpg` | `type_mismatch`, `yara:SUSP_Matrix_Marker` | yes |

Decoys that must score ≤ 5 and produce no YARA, type, archive, macro or EICAR finding: `app.js`, `build.sh`, `data.json`, `logs.tar.gz`, `mentions_mz_and_elf.txt`, `mz_initials.csv`, `photo.png`, `plain.zip`, `report.docx`, `report.pdf`, `route_marker_without_magic.txt`, `route_marker_wrong_magic.bin`, `split_marker.txt`, `tool`.

## Measurement notes

- **Timings in this container vary by up to ~1.7x between runs** (shared CPUs). Item 4 measured the pruned
  four-source set at 17.1 s; in the run above it took 30.1 s. Re-running the Item 4 commit and the final code back to
  back, both without archive inspection, gave 26.1 s and 24.8 s: no regression, just a noisier machine. Compare
  numbers within one table, not across reports.
- Back-to-back on the same machine state, four-source set, archive inspection off: **unpruned 160.9 s (two passes: 159.4, 162.4) vs pruned
  27.8 s** (5.8x faster). Unpruned that is 7.6x the 21.25 s Phase 1.5 baseline wall-clock (on 4 workers vs 1 thread: far more per core): the trigger for pruning.
- Archive inspection (115 zip/gzip/Office files, 7.9 MB, members scanned with every rule) adds ~11 s to the four-source
  run (28.1 s vs 38.9 s, same session); not measured separately for the default set.
- Cache hit rate on the warm rerun is 99.99 %, not 100 %: one corpus file changed between the two passes.

## What this report does not show

- **The clean corpus is a Linux container.** It has 1,385 ELF files, no Windows PE files, no Mach-O, 3 Office
  documents and 1 PDF. The FP gate therefore says very little about the ~12,000 PE-only rules or about Office/PDF
  rules: they could not fire on this corpus. Before relying on HIGH-tier PE rules for auto-quarantine on Windows,
  run `sentinel rules fpcheck --path` over a clean Windows install (System32, Program Files) and promote again.
- **No real malware was used**, by design. Detection quality on real samples is unmeasured: the matrix proves the
  plumbing (tiers, routes, archives, decoys, EICAR), not that the community rules catch current threats.
- Tier assignment is a heuristic over rule names and metadata (see `OVERNIGHT_LOG.md`, item 3).
- Nothing here ran on macOS or Windows.

