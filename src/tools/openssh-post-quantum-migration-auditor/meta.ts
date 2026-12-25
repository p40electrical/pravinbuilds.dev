import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "openssh-post-quantum-migration-auditor",
  name: "OpenSSH ssh-mldsa44-ed25519 Migration Auditor",
  category: "security",
  tagline:
    "Check ssh -V and ssh -Q key, catch ssh-mldsa44-ed25519 known_hosts lines that break ssh-keygen -R on pre-10.6 clients, flag 10.5 @openssh.com keys, and generate a dry-run fix script.",
  description:
    "Audit ssh -V, ssh -Q key, known_hosts, authorized_keys, and ssh_config for OpenSSH 10.6 ssh-mldsa44-ed25519 traps and generate a fix script.",
  keywords: [
    "ssh-mldsa44-ed25519 openssh 10.6 migration checker",
    "openssh 10.6 post-quantum ssh audit",
    "ssh-keygen -R not a valid known_hosts file",
    "ssh-mldsa44-ed25519@openssh.com known_hosts",
    "known_hosts ssh-mldsa44-ed25519 ubuntu 24.04",
    "authorized_keys ed25519 fallback post-quantum",
    "ssh -Q key ssh-mldsa44-ed25519 check",
    "openssh 10.6 host key migration script",
  ],
  relatedSlugs: [
    "post-quantum-godebug-builder",
    "pam-ld-preload-audit",
    "litellm-ghsa-6g5v-audit-cli",
  ],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Pasted ssh -V output, ssh -Q key lists, known_hosts, authorized_keys, and SSH config files stay in this browser tab; private key files are flagged by name and their content is never parsed or printed, and nothing is uploaded.",
  howItWorks: [
    "Run ssh -V and ssh -Q key on the oldest client that shares the SSH files, then paste both outputs. The auditor compares the version with OpenSSH 10.6 and checks whether ssh-mldsa44-ed25519 or only the experimental @openssh.com name is listed.",
    "Paste or open known_hosts, authorized_keys, ssh_config, and sshd_config. Separate several files with a '### file: <name>' line before each one, or use Open files to add them in one batch.",
    "Review findings with file and line numbers: ssh-mldsa44-ed25519 lines in known_hosts on pre-10.6 clients, experimental 10.4/10.5 @openssh.com keys, DSA entries, classical Ed25519 fallback in authorized_keys, and HostKeyAlgorithms order.",
    "Copy the findings report, download the dry-run-first bash fix script (it needs --apply to edit known_hosts and makes a backup first), or send the JSON report to the JSON Formatter.",
  ],
  faqs: [
    {
      question: "Why does ssh-keygen -R fail after adding an ssh-mldsa44-ed25519 known_hosts line?",
      answer:
        "Clients older than OpenSSH 10.6 do not know the ssh-mldsa44-ed25519 key type. ssh still connects with that line present, but ssh-keygen -R and ssh-keygen -H refuse the whole known_hosts file and leave it unchanged for every host, and ssh-keygen -R still exits 0. This was reproduced on OpenSSH 9.2p1 (Debian 12) and 9.6p1 (Ubuntu 24.04). Remove the ssh-mldsa44-ed25519 lines on pre-10.6 clients, or upgrade those clients to 10.6 or later. The fix script tab generates a dry-run-first command for this recovery.",
    },
    {
      question:
        "What is the difference between ssh-mldsa44-ed25519 and ssh-mldsa44-ed25519@openssh.com?",
      answer:
        "ssh-mldsa44-ed25519 is the standard hybrid ML-DSA-44 and Ed25519 signature enabled by default in OpenSSH 10.6. ssh-mldsa44-ed25519@openssh.com is the experimental name from OpenSSH 10.4 and 10.5 (including Ubuntu 26.10's 10.5p1 package). OpenSSH 10.6 removed the vendor suffix, so keys generated with the experimental name must be regenerated and their known_hosts, authorized_keys, and ssh_config entries replaced. A client whose ssh -Q key lists only the @openssh.com name cannot use the standard type.",
    },
    {
      question: "What does the auditor warn about in authorized_keys?",
      answer:
        "If authorized_keys contains ssh-ed25519 keys and no ssh-mldsa44-ed25519 key, the auditor raises a medium finding for the classical Ed25519 fallback path: users on OpenSSH 10.6 clients still authenticate with the classical key, so the server-side migration is incomplete. It also flags ssh-dss keys as high, the no-touch-required option as medium, experimental @openssh.com keys as high, and ssh-rsa entries as informational because modern servers sign with rsa-sha2-512 or rsa-sha2-256.",
    },
    {
      question: "Does the auditor read my private keys or upload my files?",
      answer:
        "No. The audit runs in this browser tab on the text you paste or open, and nothing is sent to a server. Private key files (for example ~/.ssh/id_ed25519) are detected by path and flagged with a hidden-content note; their key body is never parsed, echoed in the report, included in the JSON, or used in the fix script. The generated bash script is a text file you can read before running; it edits nothing unless you pass --apply.",
    },
  ],
  datePublished: "2026-12-24",
  supportsEmbed: true,
};
