import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "dirty-wrap-ktls-audit",
  name: "Dirty Wrap kTLS Audit Script",
  category: "security",
  tagline:
    "Generate a read-only Bash host scanner for CVE-2026-145930 (Dirty Wrap), weak blacklist tls rules, and Docker exposure, then triage pasted host evidence.",
  description:
    "Read-only Bash audit for Dirty Wrap (CVE-2026-145930): check Linux kTLS kernels, tls and bonding modules, weak blacklist tls rules, and Docker escape exposure.",
  keywords: [
    "dirty wrap cve-2026-145930 audit script",
    "dirty wrap ktls bonding blacklist fails",
    "linux ktls vulnerability check",
    "blacklist tls install tls /bin/false",
    "ktls docker container escape audit",
    "lsmod tls bonding check",
    "linux kernel 6.1.195 6.12.122 fixed dirty wrap",
    "cve-2026-145930 mitigation script",
  ],
  relatedSlugs: ["pam-ld-preload-audit", "litellm-ghsa-6g5v-audit-cli", "ci-log-exfil-auditor"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "The script settings and any host evidence you paste are processed in this browser tab; the generated script and findings are never uploaded, logged, or saved.",
  howItWorks: [
    "Choose a host profile (generic, self-hosted CI runner, or container host), the modprobe.d directories, and the Docker socket path. The defaults cover Debian, Ubuntu, RHEL, and SUSE layouts.",
    "Copy the generated read-only Bash script and run it on the host. It prints [CRITICAL], [HIGH], [WARN], [INFO], and [OK] findings with a summary, exits 0, and never writes files or reloads modules.",
    "Paste the script output or raw uname -r, lsmod, modprobe.d, docker ps, docker inspect, and docker.sock evidence into Host evidence. Review the findings report or JSON, patch the kernel, and replace blacklist tls with install tls /bin/false where kTLS is not needed.",
  ],
  faqs: [
    {
      question: "How do I check a Linux host for Dirty Wrap (CVE-2026-145930)?",
      answer:
        "Run the generated read-only script on the host. It compares uname -r against the affected range (Linux 4.20 through 6.1.194, 6.6.164, 6.12.121, 6.18.67, and 7.3.8, plus the RHEL 8.10 4.18.0-553 backport), checks lsmod and /proc/modules for tls and bonding, scans modprobe.d for blacklist tls versus install tls /bin/false, and records Docker sockets, containers, and privileged containers. Paste the output back into the tool to get prioritized findings.",
    },
    {
      question: "Why does blacklist tls fail when bonding is loaded?",
      answer:
        "The modprobe blacklist directive only blocks automatic alias-based loading by udev or request_module; it does not stop other modules from depending on tls or an explicit modprobe tls. The bonding module has a dependency on tls in affected kernels, so loading bonding pulls tls in even when a file says blacklist tls. Use install tls /bin/false to make every load attempt fail, then verify tls is not already loaded with lsmod.",
    },
    {
      question: "Does updating Docker images fix Dirty Wrap in containers?",
      answer:
        "No. Containers share the host kernel. Dirty Wrap is an out-of-bounds write in the host kernel's kTLS send path that overwrites page-cache pages, so a default container can escalate to host root when the host kernel is vulnerable and the tls module is loaded. Rebuilding images does not change the host kernel; patch the host kernel to a fixed release (6.1.195+, 6.6.165+, 6.12.122+, 6.18.68+, 7.3.9+, or 7.4-rc6+) or block and unload tls.",
    },
    {
      question: "Does the generated script change the host or upload evidence?",
      answer:
        "The generated dirty-wrap-audit.sh script is read-only. It reads uname, lsmod, /proc/modules, modprobe.d, the Docker socket, docker ps, and docker inspect, prints findings to stdout, and exits 0; it never writes files, edits modprobe rules, runs modprobe -r, or restarts services. The browser tool builds the script and triages pasted evidence in the current tab, and nothing is uploaded, logged, or saved. Review output before sharing because module lists and container names can be sensitive.",
    },
  ],
  datePublished: "2026-12-24",
  supportsEmbed: true,
};
