import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "aws-cidr-calculator",
  name: "AWS VPC CIDR Subnet IP Range Calculator",
  category: "developer",
  tagline:
    "Split an AWS VPC CIDR into multi-AZ subnets with exact IP ranges, usable host counts after 5 reserved IPs, and a copyable plan.",
  description:
    "Calculate AWS VPC subnet IP ranges, usable host counts after 5 reserved IPs, and multi-AZ CIDR splits. See .0 to .255 before you create a subnet.",
  keywords: [
    "aws vpc cidr subnet ip range calculator",
    "aws subnet calculator",
    "aws vpc subnet 5 reserved ip addresses",
    "aws vpc cidr calculator",
    "usable ip addresses per subnet",
    "multi az subnet cidr plan",
    "aws /28 usable ips",
    "cidr to ip range",
  ],
  relatedSlugs: [
    "terraform-lockfile-verifier",
    "cloudformation-stack-alias-validator",
    "json-formatter",
  ],
  execution: "local",
  privacyNote:
    "The CIDR block and subnet settings are calculated in this tab; nothing is uploaded, and share links keep state only in the URL hash.",
  howItWorks: [
    "Enter a VPC IPv4 CIDR block such as 10.0.0.0/16. AWS VPC blocks must be /16 to /28; host bits are normalized to the network address with a warning.",
    "Pick a subnet prefix (/16 to /28), the number of Availability Zones (1 to 6), and how many subnets each AZ gets. Blocks are assigned in order, AZ-A first, then AZ-B, and so on.",
    "Read each subnet's usable range and the 5 addresses AWS reserves in every subnet, then copy the plan or JSON. Share keeps only your settings in the URL hash.",
  ],
  faqs: [
    {
      question: "How many usable IP addresses are in an AWS /24 subnet?",
      answer:
        "A /24 has 256 addresses minus the 5 that AWS reserves in every subnet: .0 network address, .1 VPC router, .2 reserved by AWS (the Amazon-provided DNS server is the VPC base + 2, and subnet base + 2 is also reserved), .3 future use, and .255 broadcast. That leaves 251 usable IPs. A /20 has 4,096 total and 4,091 usable, and the smallest allowed subnet, /28, has 16 total and 11 usable.",
    },
    {
      question: "Why does AWS allow only /16 to /28 for VPC and subnet IPv4 CIDRs?",
      answer:
        "An AWS VPC IPv4 block must be /16 (65,536 addresses) to /28 (16 addresses), and each subnet must also be /16 to /28 inside that block. A /29 has only 8 addresses, and after AWS reserves 5 just 3 would remain. IPv6 VPCs use /56 blocks with /64 subnets, where AWS does not reserve 5 addresses.",
    },
    {
      question: "What happens if my input has host bits set, like 10.0.5.1/16?",
      answer:
        "The tool normalizes it to the network address 10.0.0.0/16 and reports a warning. Use the network address when you create a VPC or subnet: 10.0.5.1/16 names a host inside 10.0.0.0/16, not a separate block.",
    },
    {
      question: "Can I use a public or non-private CIDR block for an AWS VPC?",
      answer:
        "AWS accepts an IPv4 block from /16 to /28 that does not overlap another VPC, including publicly routable ranges, but RFC 1918 ranges (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16) avoid conflicts with internet destinations. The planner warns when a block is outside RFC 1918 or sits in loopback, link-local, carrier-grade NAT, or multicast space.",
    },
  ],
  datePublished: "2026-12-26",
  supportsEmbed: true,
};
