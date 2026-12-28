export const MAX_CONFIG_CHARS = 512_000;
export const MAX_PROJECTS = 100;

export const MICROVM_ENV_TYPE = "ARM_LAMBDA_MICROVM";
export const MICROVM_IMAGE_REPO = "aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard";
export const MICROVM_IMAGE_PREFIX = `${MICROVM_IMAGE_REPO}:`;
export const MIN_TIMEOUT_MINUTES = 5;
export const MAX_TIMEOUT_MINUTES = 480;
export const DEFAULT_TIMEOUT_MINUTES = 60;
export const DEFAULT_RUNTIME_TAG = "python3.14";
export const DEFAULT_COMPUTE_TYPE = "BUILD_MICROVM_BASE_2GB";
export const RULE_COUNT = 10;

export const SUPPORTED_RUNTIME_TAGS = [
  "dotnet10",
  "go1.26",
  "go1.27",
  "corretto11",
  "corretto17",
  "corretto21",
  "corretto25",
  "nodejs22",
  "nodejs24",
  "nodejs26",
  "python3.11",
  "python3.12",
  "python3.13",
  "python3.14",
  "python3.15",
  "ruby3.4",
  "ruby4.0",
  "rust1.99",
] as const;

export type RuntimeTag = (typeof SUPPORTED_RUNTIME_TAGS)[number];

export interface MicrovmComputeTier {
  computeType: string;
  baseMemory: string;
  baseVcpu: number;
  peakMemory: string;
  peakVcpu: number;
  maxDisk: string;
}

export const MICROVM_COMPUTE_TIERS: MicrovmComputeTier[] = [
  {
    computeType: "BUILD_MICROVM_BASE_512MB",
    baseMemory: "0.5 GiB",
    baseVcpu: 0.25,
    peakMemory: "2 GiB",
    peakVcpu: 1,
    maxDisk: "10 GB",
  },
  {
    computeType: "BUILD_MICROVM_BASE_1GB",
    baseMemory: "1 GiB",
    baseVcpu: 0.5,
    peakMemory: "4 GiB",
    peakVcpu: 2,
    maxDisk: "16 GB",
  },
  {
    computeType: "BUILD_MICROVM_BASE_2GB",
    baseMemory: "2 GiB",
    baseVcpu: 1,
    peakMemory: "8 GiB",
    peakVcpu: 4,
    maxDisk: "32 GB",
  },
  {
    computeType: "BUILD_MICROVM_BASE_4GB",
    baseMemory: "4 GiB",
    baseVcpu: 2,
    peakMemory: "16 GiB",
    peakVcpu: 8,
    maxDisk: "64 GB",
  },
  {
    computeType: "BUILD_MICROVM_BASE_8GB",
    baseMemory: "8 GiB",
    baseVcpu: 4,
    peakMemory: "32 GiB",
    peakVcpu: 16,
    maxDisk: "128 GB",
  },
];

export const COMPUTE_TYPES = MICROVM_COMPUTE_TIERS.map((tier) => tier.computeType);

export interface SupportedRegion {
  code: string;
  name: string;
}

export const SUPPORTED_REGIONS: SupportedRegion[] = [
  { code: "us-east-1", name: "US East (N. Virginia)" },
  { code: "us-east-2", name: "US East (Ohio)" },
  { code: "us-west-1", name: "US West (N. California)" },
  { code: "us-west-2", name: "US West (Oregon)" },
  { code: "ap-east-1", name: "Asia Pacific (Hong Kong)" },
  { code: "ap-southeast-5", name: "Asia Pacific (Malaysia)" },
  { code: "ap-south-1", name: "Asia Pacific (Mumbai)" },
  { code: "ap-northeast-3", name: "Asia Pacific (Osaka)" },
  { code: "ap-northeast-2", name: "Asia Pacific (Seoul)" },
  { code: "ap-southeast-1", name: "Asia Pacific (Singapore)" },
  { code: "ap-southeast-2", name: "Asia Pacific (Sydney)" },
  { code: "ap-southeast-7", name: "Asia Pacific (Thailand)" },
  { code: "ap-northeast-1", name: "Asia Pacific (Tokyo)" },
  { code: "ca-central-1", name: "Canada (Central)" },
  { code: "eu-central-1", name: "Europe (Frankfurt)" },
  { code: "eu-west-1", name: "Europe (Ireland)" },
  { code: "eu-west-2", name: "Europe (London)" },
  { code: "eu-west-3", name: "Europe (Paris)" },
  { code: "eu-south-2", name: "Europe (Spain)" },
  { code: "eu-north-1", name: "Europe (Stockholm)" },
  { code: "sa-east-1", name: "South America (São Paulo)" },
];

export const SUPPORTED_REGION_CODES = SUPPORTED_REGIONS.map((region) => region.code);

export const RULE_DEFINITIONS = [
  {
    number: 1,
    id: "arm-only",
    title: "ARM architecture only (ARM_LAMBDA_MICROVM)",
  },
  {
    number: 2,
    id: "timeout-5-480",
    title: "Build timeout is 5 to 480 minutes",
  },
  {
    number: 3,
    id: "managed-image",
    title: "CodeBuild-managed Lambda MicroVM image only",
  },
  {
    number: 4,
    id: "no-vpc-efs",
    title: "No VPC connectivity or Amazon EFS file systems",
  },
  {
    number: 5,
    id: "no-fleet-compute-config",
    title: "No reserved capacity fleets or computeConfiguration",
  },
  {
    number: 6,
    id: "no-batch",
    title: "No batch builds or BUILD_BATCH webhooks",
  },
  {
    number: 7,
    id: "no-local-cache",
    title: "No local caching (use S3 or NO_CACHE)",
  },
  {
    number: 8,
    id: "no-docker-server",
    title: "No Docker image server",
  },
  {
    number: 9,
    id: "no-host-kernel",
    title: "No hostKernel setting",
  },
  {
    number: 10,
    id: "no-debug-session",
    title: "No Session Manager debugging (debugSessionEnabled)",
  },
] as const;

export const SAMPLE_CONFIG = `{
  "name": "checkout-api",
  "description": "Builds and tests the checkout API",
  "source": {
    "type": "GITHUB",
    "location": "https://github.com/acme/checkout-api",
    "buildspec": "buildspec.yml"
  },
  "artifacts": {
    "type": "NO_ARTIFACTS"
  },
  "environment": {
    "type": "LINUX_CONTAINER",
    "computeType": "BUILD_GENERAL1_MEDIUM",
    "image": "aws/codebuild/amazonlinux-x86_64-standard:5.0",
    "privilegedMode": true,
    "imagePullCredentialsType": "SERVICE_ROLE",
    "fleet": {
      "fleetArn": "arn:aws:codebuild:us-east-1:111122223333:fleet/checkout-fleet"
    },
    "registryCredential": {
      "credential": "arn:aws:secretsmanager:us-east-1:111122223333:secret:dockerhub",
      "credentialProvider": "SECRETS_MANAGER"
    },
    "dockerServer": {
      "computeType": "BUILD_GENERAL1_MEDIUM"
    },
    "hostKernel": "LINUX_KERNEL_4",
    "environmentVariables": [
      { "name": "NODE_ENV", "value": "test", "type": "PLAINTEXT" }
    ]
  },
  "serviceRole": "arn:aws:iam::111122223333:role/codebuild-checkout-api",
  "timeoutInMinutes": 720,
  "cache": {
    "type": "LOCAL",
    "modes": ["LOCAL_DOCKER_LAYER_CACHE", "LOCAL_SOURCE_CACHE"]
  },
  "vpcConfig": {
    "vpcId": "vpc-0a1b2c3d4e5f6a7b8",
    "subnets": ["subnet-0aaa1111", "subnet-0bbb2222"],
    "securityGroupIds": ["sg-0ccc3333"]
  },
  "fileSystemLocations": [
    {
      "identifier": "efs-cache",
      "location": "fs-0123456789abcdef0.efs.us-east-1.amazonaws.com:/cache",
      "mountPoint": "/mnt/cache",
      "type": "EFS"
    }
  ],
  "buildBatchConfig": {
    "serviceRole": "arn:aws:iam::111122223333:role/codebuild-batch",
    "restrictions": { "maximumBuildsAllowed": 10 }
  },
  "debugSessionEnabled": true
}`;
