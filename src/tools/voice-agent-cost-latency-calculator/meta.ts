import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "voice-agent-cost-latency-calculator",
  name: "Voice Agent Cost & Latency Calculator",
  category: "ai",
  tagline:
    "Compare Meta Muse Realtime Voice ($0.02/min + delegation) vs cascaded Inworld Realtime STT-1.5 ($0.10/hr + LLM/TTS) and copy a session.delegation JSON template.",
  description:
    "Compare Meta Muse Realtime Voice ($0.02/min, 880 ms TTFA) vs cascaded Inworld Realtime STT-1.5 ($0.10/hr, 58 ms TTFS) on cost, latency, and delegation JSON.",
  keywords: [
    "meta muse realtime voice 0.02 minute vs inworld stt 1.5 cost calculator",
    "meta muse realtime voice pricing calculator",
    "inworld realtime stt-1.5 cost latency",
    "session.delegation json template",
    "voice agent ttfa vs ttfs latency",
    "speech to speech vs cascaded voice agent cost",
    "sava turn detection latency",
    "inworld voice profile diarization calculator",
  ],
  relatedSlugs: ["decision-model-schema-cost-calc", "llm-image-token-calculator", "json-formatter"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "All pricing inputs, latency assumptions, and custom session.delegation tool schemas are calculated and validated in this browser tab; nothing is uploaded or sent to Meta or Inworld.",
  howItWorks: [
    "Set monthly call volume, average duration, turns per call, and silence share—or pick one of the four voice-agent presets—to model connected-session billing versus VAD-gated STT billing.",
    "Adjust Meta Muse Realtime Voice delegation mode (RESPONSES, CLIENT, or NONE), backend token rates, and Inworld STT-1.5 add-ons (Speaker Diarization, Voice Profile, SAVA endpointing, downstream LLM, and TTS).",
    "Compare true per-call, hourly, monthly, break-even, and end-to-end turn latency budgets, then copy the report, CSV breakdown, or validated session.delegation WebSocket JSON template.",
  ],
  faqs: [
    {
      question:
        "Why can you not compare Meta Muse's $0.02/min directly against Inworld STT-1.5's $0.10/hr?",
      answer:
        "Meta Muse Realtime Voice ($0.02/min, or $1.20/hr) is an end-to-end speech-to-speech session that handles listening, turn-taking, and spoken replies—plus optional silence billing because WebSocket time runs continuously. Inworld Realtime STT-1.5 ($0.10/hr) covers only speech-to-text and SAVA turn detection; a cascaded voice agent still pays for a downstream LLM, a TTS voice model, and optional diarization or Voice Profile add-ons.",
    },
    {
      question: "What does Meta Muse Realtime Voice bill during silence or pauses?",
      answer:
        "Meta bills $0.02 per minute of connected WebSocket session time, metered per second and inclusive of silence. On a call with 45% silence, you still pay the full session rate for listening time. In contrast, a cascaded pipeline using client-side VAD can stop streaming silence to STT-1.5 and bill only active user speech, though continuous streaming simplifies barge-in and SAVA turn detection.",
    },
    {
      question: "When should I use session.delegation type RESPONSES versus CLIENT?",
      answer:
        "Use RESPONSES when you want Meta's server-side Muse text model to execute JSON Schema function tools or web_search in the background; those delegation tokens are billed separately at the chosen backend text model's per-token rate. Use CLIENT when your application owns tool execution, private databases, or a custom agent framework—you pay Meta only the $0.02/min voice rate plus your own backend compute.",
    },
    {
      question:
        "Are the pricing rates and latency numbers hardcoded or editable, and does anything leave my browser?",
      answer:
        "The published anchor rates ($0.02/min and 880 ms TTFA for Muse Realtime Voice; $0.10/hr and 58 ms TTFS for Inworld Realtime STT-1.5) are loaded as defaults, while delegation token rates, Inworld diarization and Voice Profile add-ons, SAVA endpointing, downstream LLM, and TTS inputs are all editable so you can match your plan tier. Every calculation and JSON schema check runs inside this browser tab with zero network uploads.",
    },
  ],
  datePublished: "2026-12-21",
  supportsEmbed: true,
};
