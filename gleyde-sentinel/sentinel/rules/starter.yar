/*
 * Gleyde Sentinel starter YARA rules.
 *
 * Harmless detection logic only. Each rule's meta block feeds the risk score:
 *   score       points added when the rule matches (default 30)
 *   category    "content" (default) or "decisive" (bypasses the second-signal gate)
 *   tier        "high", "suspicious" or "informational" (see README "Rule tiers")
 *   description reason shown in reports
 *
 * Rules run on the first `sample_bytes` of each file (in memory, never on disk paths).
 * Some strings are hex-encoded so this file is not itself flagged by other
 * anti-virus products that scan it.
 */

rule EICAR_Test_File
{
    meta:
        tier = "high"
        description = "EICAR anti-virus test file (harmless by design)"
        score = 100
        category = "decisive"
    strings:
        $eicar = { 58 35 4F 21 50 25 40 41 50 5B 34 5C 50 5A 58 35 34 28 50 5E 29 37 43 43 29 37 7D 24 45 49 43 41 52 2D 53 54 41 4E 44 41 52 44 2D 41 4E 54 49 56 49 52 55 53 2D 54 45 53 54 2D 46 49 4C 45 21 24 48 2B 48 2A }
    condition:
        $eicar at 0 or ($eicar and filesize < 4KB)
}

rule Packed_UPX_Executable
{
    meta:
        tier = "suspicious"
        description = "executable packed with UPX (common for malware, also some legit tools)"
        score = 30
    strings:
        $s0 = "UPX0"
        $s1 = "UPX1"
        $s2 = "UPX!"
    condition:
        // Packers write these into the headers (PE section names, the ELF l_info block).
        // Anywhere else they are data, e.g. libmagic's signature table (FP gate, Phase 2B).
        (uint16(0) == 0x5A4D or uint32(0) == 0x464C457F) and
        (($s0 in (0..1024) and $s1 in (0..1024)) or $s2 in (0..1024))
}

rule Suspicious_Script_Dropper
{
    meta:
        tier = "suspicious"
        description = "script that fetches a payload and runs or saves it (WSH dropper pattern)"
        score = 40
    strings:
        $shell1 = "WScript.Shell" nocase
        $shell2 = "Shell.Application" nocase
        $dl1 = "MSXML2.XMLHTTP" nocase
        $dl2 = "WinHttp.WinHttpRequest" nocase
        $dl3 = "MSXML2.ServerXMLHTTP" nocase
        $act1 = ".Run(" nocase
        $act2 = ".ShellExecute(" nocase
        $act3 = "ADODB.Stream" nocase
    condition:
        filesize < 2MB and 1 of ($shell*) and 1 of ($dl*) and 1 of ($act*)
}

rule PowerShell_Download_Cradle
{
    meta:
        tier = "suspicious"
        description = "PowerShell encoded command or download-and-execute cradle"
        score = 40
    strings:
        $ps = "powershell" nocase
        $enc1 = "-encodedcommand" nocase
        $enc2 = /-e(nc)?\s+[A-Za-z0-9+\/]{40,}/ nocase
        $dl1 = "DownloadString" nocase
        $dl2 = "DownloadFile" nocase
        $dl3 = "Invoke-WebRequest" nocase
        $dl4 = "Net.WebClient" nocase
        $ex1 = "Invoke-Expression" nocase
        $ex2 = /\bIEX\b/ nocase
    condition:
        // Cradles are short scripts or command lines. Large binaries (e.g. git-lfs, 11 MB of Go)
        // carry these words far apart as unrelated data (FP gate, Phase 2B).
        filesize < 2MB and uint32(0) != 0x464C457F and
        uint32(0) != 0xFEEDFACF and uint32(0) != 0xCFFAEDFE and uint32(0) != 0xBEBAFECA and
        $ps and (1 of ($enc*) or (1 of ($dl*) and 1 of ($ex*)))
}

rule Known_Bad_Tool_Strings
{
    meta:
        tier = "suspicious"
        description = "command strings of credential-theft tools or ransomware backup wiping"
        score = 50
    strings:
        $m1 = { 73 65 6B 75 72 6C 73 61 3A 3A 6C 6F 67 6F 6E 70 61 73 73 77 6F 72 64 73 }
        $m2 = { 49 6E 76 6F 6B 65 2D 4D 69 6D 69 6B 61 74 7A }
        $m3 = { 6C 73 61 64 75 6D 70 3A 3A 73 61 6D }
        $r1 = { 76 73 73 61 64 6D 69 6E 20 64 65 6C 65 74 65 20 73 68 61 64 6F 77 73 }
        $r2 = { 76 73 73 61 64 6D 69 6E 2E 65 78 65 20 64 65 6C 65 74 65 20 73 68 61 64 6F 77 73 }
        $r3 = { 77 62 61 64 6D 69 6E 20 64 65 6C 65 74 65 20 63 61 74 61 6C 6F 67 }
        $r4 = { 72 65 63 6F 76 65 72 79 65 6E 61 62 6C 65 64 20 6E 6F }
    condition:
        any of them
}
