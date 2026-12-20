import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "pam-ld-preload-audit",
  name: "Linux PAM & ld.so.preload Audit Script",
  category: "security",
  tagline:
    "Build a read-only POSIX script for PAM, ld.so.preload, package integrity, and unowned .so checks, then triage pasted evidence in your browser.",
  description:
    "Generate a read-only POSIX script to audit Linux PAM configs, ld.so.preload, package integrity, and unowned .so files for backdoors on jump hosts.",
  keywords: [
    "audit linux pam backdoor expose_authtok ld.so.preload script",
    "linux pam audit script",
    "ld.so.preload audit",
    "pam_permit.so sufficient",
    "rpm -V pam dpkg --verify libpam-modules",
    "unowned .so files pam module directory",
    "f5 big-ip mcp_notify_passwdc allowlist",
    "mitre t1556.003 detection",
  ],
  relatedSlugs: ["ci-log-exfil-auditor", "terraform-lockfile-verifier", "webhook-hmac-verifier"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "The script settings and any PAM, preload, or package output you paste are processed in this browser tab; the generated script and findings are never uploaded, logged, or saved.",
  howItWorks: [
    "Choose a host profile (generic Linux or F5 BIG-IP), the package manager, and the PAM and ld.so.preload paths. The defaults cover Debian, Ubuntu, RHEL, and common Linux appliances.",
    "Copy the generated read-only POSIX script and run it on the jump host or appliance. It prints [HIGH], [WARN], and [INFO] findings, then a summary, without writing to the host.",
    "Paste the script output or raw PAM config, ld.so.preload, rpm -V, dpkg --verify, and unowned .so evidence into the Evidence triage panel. Review the findings report or JSON, then preserve evidence before removing anything.",
  ],
  faqs: [
    {
      question: "How do I audit /etc/pam.d and /etc/ld.so.preload on Linux for backdoors?",
      answer:
        "Use the Linux PAM & ld.so.preload Audit Script to generate a read-only POSIX shell script for the host. It checks every file in /etc/pam.d for expose_authtok on pam_exec.so, dangerous pam_permit.so auth lines, external program modules, absolute paths under tmp, shm, or hidden directories, and known lure filenames. It also prints /etc/ld.so.preload entries, verifies PAM packages with rpm -V pam or dpkg --verify, and lists unowned .so files in the PAM module directories. Paste the output back into the tool to triage findings with line numbers.",
    },
    {
      question: "Which PAM lines should I treat as suspicious?",
      answer:
        "Any non-comment line that loads pam_exec.so, pam_python.so, or pam_script.so is a review lead, except the stock F5 BIG-IP line password optional pam_exec.so quiet /usr/sbin/mcp_notify_passwdc. A pam_exec.so line with expose_authtok on an auth or password line hands the cleartext password to a program. An auth line with pam_permit.so always succeeds, especially with the sufficient flag. An absolute module or program path under /tmp, /var/tmp, /dev/shm, a hidden directory, or parent traversal is a high-confidence backdoor lead, and so is a module named libselinux.so.8 or pam_linux.so.",
    },
    {
      question: "Does rpm -V or dpkg --verify prove a Linux host is clean?",
      answer:
        "No. rpm -V pam and dpkg --verify compare files with the local package database, and an attacker with root can alter that database too. A digest mismatch on a PAM module is a strong tampering lead, while config-file changes are common after normal edits. A clean result only means the files match the database; combine it with unowned .so checks, file hashes against vendor sources, and a rebuild from known-good media when you find an unexplained module or config line.",
    },
    {
      question: "Does the audit script change the host or upload evidence?",
      answer:
        "The generated pam-audit.sh script is read-only. It prints findings to stdout and never writes files, edits /etc/pam.d, touches /etc/ld.so.preload, changes packages, or restarts services. The browser tool builds the script and triages pasted evidence in the current tab; nothing is uploaded, logged, or saved. Review command output before you share it, because hostnames, paths, and package versions can be sensitive.",
    },
  ],
  datePublished: "2026-12-20",
  supportsEmbed: true,
};
