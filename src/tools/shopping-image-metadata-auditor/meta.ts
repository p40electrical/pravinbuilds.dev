import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "shopping-image-metadata-auditor",
  name: "Google Shopping Image Metadata Auditor",
  category: "security",
  tagline:
    "Drop product images to find EXIF GPS and device leaks, check IPTC DigitalSourceType and C2PA AI tags, test the 500x500 px minimum, and copy selective exiftool commands.",
  description:
    "Audit Google Shopping product images for EXIF GPS and device leaks, IPTC and C2PA AI tags, and the 500x500 px minimum, then copy exiftool cleanup commands.",
  keywords: [
    "google shopping product image exif c2pa iptc metadata checker stripper",
    "google shopping image metadata exif gps",
    "iptc digitalsourcetype trainedalgorithmicmedia check",
    "c2pa content credentials jpeg png checker",
    "google merchant center 500x500 image minimum",
    "exiftool remove gps keep ai metadata",
    "product image metadata audit tool",
    "strip exif gps from product photos",
  ],
  relatedSlugs: ["pan-pii-redactor", "llm-image-token-calculator", "har-to-curl"],
  execution: "local",
  privacyNote:
    "Your product images are read in this browser tab and never uploaded; metadata parsing, audit results, and generated exiftool commands stay on your device.",
  howItWorks: [
    "Drop or choose JPEG, PNG, WebP, GIF, BMP, or TIFF product images, or click Load Example to audit a sample JPEG with GPS and AI provenance plus a sample PNG with creator fields.",
    "Each file is parsed locally for EXIF, XMP, IPTC, PNG text chunks, and C2PA/JUMBF blocks. Results show GPS, device serials, creator and contact fields, embedded thumbnails, dimensions, file size, and AI provenance tags.",
    "Flag each image as AI-generated when needed, pick the IPTC DigitalSourceType value, then copy the selective exiftool commands. Commands keep AI provenance tags on AI images and can strip everything else.",
  ],
  faqs: [
    {
      question: "Why does Google Shopping show product image metadata to shoppers?",
      answer:
        "Google added an Original image downloads and embedded metadata section to the Merchant Center image_link and additional_image_link help pages in December 2026. It says users across Google shopping experiences may be able to download the original image file, served as provided from a feed, a Merchant Center upload, or a website crawl, with EXIF, camera or device details, creator or copyright information, C2PA or IPTC tags, and other embedded data. It applies to new and existing product images. Remove metadata you do not want exposed before upload.",
    },
    {
      question: "Which AI provenance tags must stay on AI-generated product images?",
      answer:
        "Google Merchant Center requires images created with generative AI to carry metadata such as the IPTC DigitalSourceType tag TrainedAlgorithmicMedia, and says not to remove AI provenance or disclosure metadata. The IPTC NewsCodes TrainedAlgorithmicMedia, CompositeSynthetic, and AlgorithmicMedia should be preserved, along with any C2PA manifest. A blanket exiftool -all= strip deletes both, so use selective commands on AI images.",
    },
    {
      question: "What is the 500x500 px Google Shopping image minimum and its date?",
      answer:
        "Merchant Center will require at least 500 x 500 pixels for all product images from January 31, 2027. Until then, the legacy minimums are 100 x 100 px for non-clothing and 250 x 250 px for apparel, and warnings for images under 500 x 500 px began in 2026. Google recommends 1500 x 1500 px or above, and images must stay under 64 megapixels and 16 MB.",
    },
    {
      question: "Does the auditor upload my product photos, and does it edit them?",
      answer:
        "No. Files are read in the browser tab with the File API, and metadata is parsed from the file bytes without uploading, logging, or editing the image. The tool only outputs exiftool commands for you to run locally on copies. Share links store settings and file-name AI flags in the URL hash, never image bytes.",
    },
  ],
  datePublished: "2026-12-21",
  supportsEmbed: true,
};
