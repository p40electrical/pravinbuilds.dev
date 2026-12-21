import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  Info,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  buildFactoryYaml,
  DEFAULT_CONFIG,
  EMPTY_CONFIG,
  type FactoryConfig,
  type GateConfig,
  SAMPLE_YAML,
  type SpecVersion,
  type StageConfig,
  type TransitionConfig,
  validateFactoryYaml,
} from "./logic";
import { meta } from "./meta";

type Mode = "builder" | "validate";

interface SharedState {
  mode?: Mode;
  config?: unknown;
  yamlInput?: string;
}

const SHARE_HASH_LIMIT = 14_000;

let idCounter = 0;

function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
}

const fieldClass =
  "ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-[12px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "text-[11px] font-medium text-ink";
const smallButtonClass =
  "inline-flex h-7 items-center gap-1 rounded border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

function defaultModelFor(version: SpecVersion): string {
  return version === "v1alpha1" ? "auto" : "claude-sonnet-4-6";
}

function normalizeConfig(value: unknown): FactoryConfig {
  if (!value || typeof value !== "object") return DEFAULT_CONFIG;
  const raw = value as Partial<FactoryConfig>;
  const specVersion: SpecVersion = raw.specVersion === "v1alpha1" ? "v1alpha1" : "0.2.0";
  const codeForge =
    raw.codeForge === "gitlab" || raw.codeForge === "azure-devops" ? raw.codeForge : "github";
  const repositories =
    Array.isArray(raw.repositories) && raw.repositories.length > 0
      ? raw.repositories.map((repo) => ({
          id: typeof repo?.id === "string" && repo.id ? repo.id : nextId("repo"),
          owner: typeof repo?.owner === "string" ? repo.owner : "",
          name: typeof repo?.name === "string" ? repo.name : "",
        }))
      : [{ id: nextId("repo"), owner: "", name: "" }];
  const stages = Array.isArray(raw.stages)
    ? raw.stages.map((stage) => ({
        id: typeof stage?.id === "string" && stage.id ? stage.id : nextId("stage"),
        name: typeof stage?.name === "string" ? stage.name : "",
        worker: typeof stage?.worker === "string" ? stage.worker : "foreman",
        prompt: typeof stage?.prompt === "string" ? stage.prompt : "",
        gate: {
          enabled: Boolean(stage?.gate?.enabled),
          name: typeof stage?.gate?.name === "string" ? stage.gate.name : "",
          when: typeof stage?.gate?.when === "string" ? stage.gate.when : "",
          prompt: typeof stage?.gate?.prompt === "string" ? stage.gate.prompt : "",
          outputs: typeof stage?.gate?.outputs === "string" ? stage.gate.outputs : "",
        },
        transitions: Array.isArray(stage?.transitions)
          ? stage.transitions.map((transition) => ({
              id:
                typeof transition?.id === "string" && transition.id
                  ? transition.id
                  : nextId("transition"),
              stage: typeof transition?.stage === "string" ? transition.stage : "",
              when: typeof transition?.when === "string" ? transition.when : "",
            }))
          : [],
      }))
    : [];
  return {
    specVersion,
    name: typeof raw.name === "string" ? raw.name : "",
    description: typeof raw.description === "string" ? raw.description : "",
    codeForge,
    repositories,
    model: typeof raw.model === "string" ? raw.model : defaultModelFor(specVersion),
    runner: typeof raw.runner === "string" ? raw.runner : "",
    stages,
  };
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function severityTone(severity: "error" | "warning" | "info"): string {
  if (severity === "error") return "border-danger/30 bg-danger/10 text-danger";
  if (severity === "warning") return "border-border-default bg-surface text-ink";
  return "border-border-default bg-subtle text-ink-muted";
}

export default function Tool() {
  const [mode, setMode] = useState<Mode>("builder");
  const [config, setConfig] = useState<FactoryConfig>(DEFAULT_CONFIG);
  const [yamlInput, setYamlInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setMode("validate");
      setYamlInput(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (restored.mode === "builder" || restored.mode === "validate") setMode(restored.mode);
      if (restored.config !== undefined) setConfig(normalizeConfig(restored.config));
      if (typeof restored.yamlInput === "string") setYamlInput(restored.yamlInput);
    });
  }, []);

  const hasBuilderContent =
    config.name.trim().length > 0 ||
    config.description.trim().length > 0 ||
    config.repositories.some((repo) => repo.owner.trim() || repo.name.trim()) ||
    config.stages.length > 0;

  const built = useMemo(
    () => (mode === "builder" && hasBuilderContent ? buildFactoryYaml(config) : null),
    [mode, config, hasBuilderContent],
  );

  const yamlText = mode === "builder" ? (built?.ok ? built.yaml : "") : yamlInput;
  const validation = useMemo(
    () => (yamlText.trim() ? validateFactoryYaml(yamlText) : null),
    [yamlText],
  );
  const outputText = mode === "builder" ? yamlText : (validation?.report ?? "");
  const visibleError = error ?? (mode === "builder" && built && !built.ok ? built.error : null);

  const updateConfig = <Key extends keyof FactoryConfig>(key: Key, value: FactoryConfig[Key]) => {
    setConfig((current) => ({ ...current, [key]: value }));
    setError(null);
  };

  const updateRepo = (index: number, key: "owner" | "name", value: string) => {
    setConfig((current) => ({
      ...current,
      repositories: current.repositories.map((repo, i) =>
        i === index ? { ...repo, [key]: value } : repo,
      ),
    }));
    setError(null);
  };

  const addRepo = () => {
    setConfig((current) => ({
      ...current,
      repositories: [...current.repositories, { id: nextId("repo"), owner: "", name: "" }],
    }));
    setError(null);
  };

  const removeRepo = (index: number) => {
    setConfig((current) => ({
      ...current,
      repositories: current.repositories.filter((_, i) => i !== index),
    }));
    setError(null);
  };

  const updateStage = (index: number, patch: Partial<StageConfig>) => {
    setConfig((current) => ({
      ...current,
      stages: current.stages.map((stage, i) => (i === index ? { ...stage, ...patch } : stage)),
    }));
    setError(null);
  };

  const updateGate = (index: number, patch: Partial<GateConfig>) => {
    setConfig((current) => ({
      ...current,
      stages: current.stages.map((stage, i) =>
        i === index ? { ...stage, gate: { ...stage.gate, ...patch } } : stage,
      ),
    }));
    setError(null);
  };

  const addStage = () => {
    setConfig((current) => ({
      ...current,
      stages: [
        ...current.stages,
        {
          id: nextId("stage"),
          name: `stage-${current.stages.length + 1}`,
          worker: "foreman",
          prompt: "",
          gate: { enabled: false, name: "", when: "", prompt: "", outputs: "" },
          transitions: [{ id: nextId("transition"), stage: "end", when: "" }],
        },
      ],
    }));
    setError(null);
  };

  const removeStage = (index: number) => {
    setConfig((current) => ({
      ...current,
      stages: current.stages.filter((_, i) => i !== index),
    }));
    setError(null);
  };

  const updateTransition = (
    stageIndex: number,
    transitionIndex: number,
    patch: Partial<TransitionConfig>,
  ) => {
    setConfig((current) => ({
      ...current,
      stages: current.stages.map((stage, i) =>
        i === stageIndex
          ? {
              ...stage,
              transitions: stage.transitions.map((transition, j) =>
                j === transitionIndex ? { ...transition, ...patch } : transition,
              ),
            }
          : stage,
      ),
    }));
    setError(null);
  };

  const addTransition = (stageIndex: number) => {
    setConfig((current) => ({
      ...current,
      stages: current.stages.map((stage, i) =>
        i === stageIndex
          ? {
              ...stage,
              transitions: [
                ...stage.transitions,
                { id: nextId("transition"), stage: "end", when: "" },
              ],
            }
          : stage,
      ),
    }));
    setError(null);
  };

  const removeTransition = (stageIndex: number, transitionIndex: number) => {
    setConfig((current) => ({
      ...current,
      stages: current.stages.map((stage, i) =>
        i === stageIndex
          ? {
              ...stage,
              transitions: stage.transitions.filter((_, j) => j !== transitionIndex),
            }
          : stage,
      ),
    }));
    setError(null);
  };

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setMode("validate");
    setYamlInput(text);
    setError(null);
    event.target.value = "";
  };

  const handleDownload = () => {
    if (!outputText) return;
    const filename = mode === "builder" ? "factory.yaml" : "factory-validation.txt";
    const type = mode === "builder" ? "text/yaml;charset=utf-8" : "text/plain;charset=utf-8";
    const blob = new Blob([outputText], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const summary = !yamlText.trim()
    ? {
        ok: false,
        title: "Waiting for factory.yaml",
        detail:
          "Fill in the builder or switch to Validate YAML and paste a document. Nothing is uploaded.",
      }
    : validation
      ? {
          ok: validation.ok,
          title: validation.ok
            ? "Valid factory.yaml"
            : `Invalid: ${plural(validation.counts.errors, "error")}`,
          detail: `${validation.specVersion ?? "unknown version"} · ${plural(validation.stats.stages, "stage")} · ${plural(validation.stats.gates, "gate")} · ${plural(validation.stats.transitions, "transition")} · ${plural(validation.counts.warnings, "warning")}`,
        }
      : {
          ok: false,
          title: "Reading factory.yaml",
          detail: "Checking the document.",
        };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel={mode === "builder" ? "Generate YAML" : "Validate YAML"}
      outputText={outputText}
      error={visibleError}
      onRun={() => {
        if (mode === "builder") {
          if (!hasBuilderContent) {
            setError("Fill in the builder or click Load Example.");
            return;
          }
          if (built && !built.ok) {
            setError(built.error);
            return;
          }
          setError(null);
          return;
        }
        if (!yamlInput.trim()) {
          setError("Paste a factory.yaml document or click Load Example.");
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        if (mode === "builder") {
          setConfig(DEFAULT_CONFIG);
        } else {
          setYamlInput(SAMPLE_YAML);
        }
        setError(null);
      }}
      onClear={() => {
        if (mode === "builder") {
          setConfig(EMPTY_CONFIG);
        } else {
          setYamlInput("");
        }
        setError(null);
      }}
      onShareState={async () =>
        encodeStateToHash({
          mode,
          config,
          yamlInput: yamlInput.length <= SHARE_HASH_LIMIT ? yamlInput : "",
        })
      }
    >
      <div className="flex min-w-0 flex-col gap-3">
        <div className="inline-flex w-fit rounded-md border border-border-default bg-subtle p-0.5 text-xs">
          {(
            [
              { value: "builder", label: "Builder" },
              { value: "validate", label: "Validate YAML" },
            ] as const
          ).map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={mode === item.value}
              onClick={() => {
                setMode(item.value);
                setError(null);
              }}
              className={`rounded px-2.5 py-1 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                mode === item.value
                  ? "bg-surface text-ink shadow-sm"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {mode === "builder" ? (
          <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex min-w-0 flex-col gap-1">
                <span className={labelClass}>spec version</span>
                <select
                  id="factory-version"
                  value={config.specVersion}
                  onChange={(event) => {
                    const nextVersion = event.target.value as SpecVersion;
                    setConfig((current) => ({
                      ...current,
                      specVersion: nextVersion,
                      model:
                        current.model === defaultModelFor(current.specVersion)
                          ? defaultModelFor(nextVersion)
                          : current.model,
                    }));
                    setError(null);
                  }}
                  className={fieldClass}
                  data-ph-no-capture
                >
                  <option value="0.2.0">Open Factory Spec 0.2.0</option>
                  <option value="v1alpha1">Warp Factories v1alpha1</option>
                </select>
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={labelClass}>code forge</span>
                <select
                  id="factory-forge"
                  value={config.codeForge}
                  onChange={(event) =>
                    updateConfig("codeForge", event.target.value as FactoryConfig["codeForge"])
                  }
                  className={fieldClass}
                  data-ph-no-capture
                >
                  <option value="github">GitHub</option>
                  <option value="gitlab">GitLab</option>
                  <option value="azure-devops">Azure DevOps</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex min-w-0 flex-col gap-1">
                <span className={labelClass}>factory name</span>
                <input
                  id="factory-name"
                  value={config.name}
                  onChange={(event) => updateConfig("name", event.target.value)}
                  spellCheck={false}
                  placeholder="payments-factory"
                  className={fieldClass}
                  data-ph-no-capture
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={labelClass}>description (optional)</span>
                <input
                  id="factory-description"
                  value={config.description}
                  onChange={(event) => updateConfig("description", event.target.value)}
                  spellCheck={false}
                  placeholder="What this factory ships"
                  className={fieldClass}
                  data-ph-no-capture
                />
              </label>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className={labelClass}>repositories</span>
                <button type="button" onClick={addRepo} className={smallButtonClass}>
                  <Plus size={12} strokeWidth={1.75} />
                  Add repository
                </button>
              </div>
              {config.repositories.map((repo, index) => (
                <div
                  key={repo.id}
                  className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-1.5"
                >
                  <input
                    aria-label={`Repository ${index + 1} owner`}
                    value={repo.owner}
                    onChange={(event) => updateRepo(index, "owner", event.target.value)}
                    spellCheck={false}
                    placeholder="owner"
                    className={fieldClass}
                    data-ph-no-capture
                  />
                  <input
                    aria-label={`Repository ${index + 1} name`}
                    value={repo.name}
                    onChange={(event) => updateRepo(index, "name", event.target.value)}
                    spellCheck={false}
                    placeholder="repository-name"
                    className={fieldClass}
                    data-ph-no-capture
                  />
                  <button
                    type="button"
                    aria-label={`Remove repository ${index + 1}`}
                    onClick={() => removeRepo(index)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border-default bg-surface text-ink-muted transition-colors hover:border-danger hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <Trash2 size={13} strokeWidth={1.75} />
                  </button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex min-w-0 flex-col gap-1">
                <span className={labelClass}>workerDefaults.model</span>
                <input
                  id="factory-model"
                  value={config.model}
                  onChange={(event) => updateConfig("model", event.target.value)}
                  spellCheck={false}
                  placeholder={defaultModelFor(config.specVersion)}
                  className={fieldClass}
                  data-ph-no-capture
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={labelClass}>workerDefaults.runner (optional)</span>
                <input
                  id="factory-runner"
                  value={config.runner}
                  onChange={(event) => updateConfig("runner", event.target.value)}
                  spellCheck={false}
                  placeholder="linux-standard"
                  className={fieldClass}
                  data-ph-no-capture
                />
              </label>
            </div>

            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className={labelClass}>blueprint stages</span>
                <button type="button" onClick={addStage} className={smallButtonClass}>
                  <Plus size={12} strokeWidth={1.75} />
                  Add stage
                </button>
              </div>
              {config.stages.length === 0 && (
                <p className="rounded-md border border-border-default bg-subtle px-3 py-2 text-[11px] leading-relaxed text-ink-muted">
                  No stages yet. The generated factory.yaml will omit the blueprint block.
                </p>
              )}
              {config.stages.map((stage, stageIndex) => (
                <div
                  key={stage.id}
                  className="flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-subtle p-2.5"
                >
                  <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-1.5">
                    <input
                      aria-label={`Stage ${stageIndex + 1} name`}
                      value={stage.name}
                      onChange={(event) => updateStage(stageIndex, { name: event.target.value })}
                      spellCheck={false}
                      placeholder="stage-name"
                      className={fieldClass}
                      data-ph-no-capture
                    />
                    <input
                      aria-label={`Stage ${stageIndex + 1} worker`}
                      value={stage.worker}
                      onChange={(event) => updateStage(stageIndex, { worker: event.target.value })}
                      spellCheck={false}
                      placeholder="worker"
                      className={fieldClass}
                      data-ph-no-capture
                    />
                    <button
                      type="button"
                      aria-label={`Remove stage ${stageIndex + 1}`}
                      onClick={() => removeStage(stageIndex)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border-default bg-surface text-ink-muted transition-colors hover:border-danger hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <Trash2 size={13} strokeWidth={1.75} />
                    </button>
                  </div>

                  <label className="flex min-w-0 flex-col gap-1">
                    <span className={labelClass}>prompt</span>
                    <textarea
                      value={stage.prompt}
                      onChange={(event) => updateStage(stageIndex, { prompt: event.target.value })}
                      spellCheck={false}
                      placeholder="What should this stage do?"
                      className="ph-no-capture min-h-[64px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-2 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      data-ph-no-capture
                    />
                  </label>

                  <label className="flex items-center gap-1.5 text-[11px] text-ink-muted">
                    <input
                      type="checkbox"
                      checked={stage.gate.enabled}
                      onChange={(event) =>
                        updateGate(stageIndex, { enabled: event.target.checked })
                      }
                      className="h-3.5 w-3.5 accent-accent"
                      data-ph-no-capture
                    />
                    Require a human approval gate
                  </label>

                  {stage.gate.enabled && (
                    <div className="grid min-w-0 grid-cols-1 gap-2 rounded-md border border-border-default bg-surface p-2 sm:grid-cols-2">
                      <label className="flex min-w-0 flex-col gap-1">
                        <span className={labelClass}>gate name</span>
                        <input
                          value={stage.gate.name}
                          onChange={(event) => updateGate(stageIndex, { name: event.target.value })}
                          spellCheck={false}
                          placeholder="plan-review"
                          className={fieldClass}
                          data-ph-no-capture
                        />
                      </label>
                      <label className="flex min-w-0 flex-col gap-1">
                        <span className={labelClass}>when (optional)</span>
                        <input
                          value={stage.gate.when}
                          onChange={(event) => updateGate(stageIndex, { when: event.target.value })}
                          spellCheck={false}
                          placeholder="Before implementation starts."
                          className={fieldClass}
                          data-ph-no-capture
                        />
                      </label>
                      <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
                        <span className={labelClass}>gate prompt</span>
                        <input
                          value={stage.gate.prompt}
                          onChange={(event) =>
                            updateGate(stageIndex, { prompt: event.target.value })
                          }
                          spellCheck={false}
                          placeholder="Approve this plan or request changes."
                          className={fieldClass}
                          data-ph-no-capture
                        />
                      </label>
                      <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
                        <span className={labelClass}>gate outputs</span>
                        <input
                          value={stage.gate.outputs}
                          onChange={(event) =>
                            updateGate(stageIndex, { outputs: event.target.value })
                          }
                          spellCheck={false}
                          placeholder="Approval, or requested changes to the plan."
                          className={fieldClass}
                          data-ph-no-capture
                        />
                      </label>
                    </div>
                  )}

                  <div className="flex min-w-0 flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className={labelClass}>transitions</span>
                      <button
                        type="button"
                        onClick={() => addTransition(stageIndex)}
                        className={smallButtonClass}
                      >
                        <Plus size={12} strokeWidth={1.75} />
                        Add transition
                      </button>
                    </div>
                    {stage.transitions.length === 0 && (
                      <p className="text-[11px] text-ink-muted">
                        No transitions: this stage will go to end.
                      </p>
                    )}
                    {stage.transitions.map((transition, transitionIndex) => (
                      <div
                        key={transition.id}
                        className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] items-center gap-1.5"
                      >
                        <input
                          aria-label={`Stage ${stageIndex + 1} transition ${transitionIndex + 1} target`}
                          value={transition.stage}
                          onChange={(event) =>
                            updateTransition(stageIndex, transitionIndex, {
                              stage: event.target.value,
                            })
                          }
                          spellCheck={false}
                          placeholder="next stage or end"
                          className={fieldClass}
                          data-ph-no-capture
                        />
                        <input
                          aria-label={`Stage ${stageIndex + 1} transition ${transitionIndex + 1} condition`}
                          value={transition.when}
                          onChange={(event) =>
                            updateTransition(stageIndex, transitionIndex, {
                              when: event.target.value,
                            })
                          }
                          spellCheck={false}
                          placeholder="when (optional for one transition)"
                          className={fieldClass}
                          data-ph-no-capture
                        />
                        <button
                          type="button"
                          aria-label={`Remove transition ${transitionIndex + 1} from stage ${stageIndex + 1}`}
                          onClick={() => removeTransition(stageIndex, transitionIndex)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border-default bg-surface text-ink-muted transition-colors hover:border-danger hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          <Trash2 size={13} strokeWidth={1.75} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="ph-no-capture flex min-w-0 flex-col gap-2" data-ph-no-capture>
            <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <label htmlFor="factory-input" className="font-medium text-ink">
                factory.yaml
              </label>
              <div className="flex items-center gap-2 font-mono tabular-nums">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".yaml,.yml,.txt,text/yaml,text/plain"
                  onChange={handleFileUpload}
                  className="hidden ph-no-capture"
                  data-ph-no-capture
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <Upload size={12} strokeWidth={1.75} />
                  Open .yaml
                </button>
              </div>
            </div>
            <textarea
              id="factory-input"
              value={yamlInput}
              onChange={(event) => {
                setYamlInput(event.target.value);
                setError(null);
              }}
              spellCheck={false}
              placeholder={
                'schemaVersion: "0.2.0"\nname: payments-factory\nrepositories:\n  - owner: acme\n    name: payments-service\nworkerDefaults:\n  model: claude-sonnet-4-6\n'
              }
              className="ph-no-capture min-h-[420px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
            <p className="text-[11px] leading-relaxed text-ink-muted">
              Paste a complete factory.yaml. The validator checks schema fields, blueprint graph
              rules, approval gates, and cross-field constraints. It cannot see workers/ files.
            </p>
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          className="ph-no-capture flex items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          <span className="mt-0.5 shrink-0 rounded bg-accent/10 p-1 text-accent">
            {summary.ok ? (
              <CheckCircle2 size={12} strokeWidth={1.75} />
            ) : (
              <AlertTriangle size={12} strokeWidth={1.75} />
            )}
          </span>
          <span className="min-w-0">
            <span className="block font-medium">{summary.title}</span>
            <span className="mt-0.5 block leading-relaxed text-ink-muted">{summary.detail}</span>
          </span>
        </output>

        {validation && validation.findings.length > 0 && (
          <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto pr-1">
            {validation.findings.map((finding) => (
              <div
                key={`${finding.severity}-${finding.path}-${finding.line ?? 0}-${finding.column ?? 0}-${finding.message}`}
                className={`flex min-w-0 items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] leading-relaxed ${severityTone(finding.severity)}`}
              >
                <span className="shrink-0 rounded border border-current/20 px-1 py-0.5 font-mono text-[9px] uppercase tracking-wide">
                  {finding.severity}
                </span>
                <span className="min-w-0 break-words">
                  <span className="font-mono text-[10px]">
                    {finding.path || "$"}
                    {finding.line !== undefined ? ` (L${finding.line})` : ""}
                  </span>
                  <span className="block">{finding.message}</span>
                </span>
              </div>
            ))}
          </div>
        )}

        {validation && validation.companionFiles.length > 0 && (
          <div className="min-w-0 rounded-md border border-border-default bg-surface p-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
              <FileCode2 size={13} strokeWidth={1.75} className="text-accent" />
              Companion files to add
            </div>
            <ul className="mt-1.5 space-y-1">
              {validation.companionFiles.map((file) => (
                <li key={file} className="break-all font-mono text-[10px] text-ink-muted">
                  {file}
                </li>
              ))}
            </ul>
            <p className="mt-1.5 flex items-start gap-1.5 text-[10px] leading-relaxed text-ink-muted">
              <Info size={11} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
              One worker file must declare workerRole: FOREMAN. Prompt files referenced by a stage
              must exist at the listed path.
            </p>
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {mode === "builder" ? "Generated factory.yaml" : "Validation report"}
          </label>
          <button
            type="button"
            disabled={!outputText}
            onClick={handleDownload}
            className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download size={12} strokeWidth={1.75} />
            {mode === "builder" ? "Save .yaml" : "Save report"}
          </button>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder={
            mode === "builder"
              ? "The generated factory.yaml appears here."
              : "The validation report appears here."
          }
          className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Static validation only. Nothing is executed and no repository or link is opened. A valid
          factory.yaml does not prove the factory will run.
        </p>
      </div>
    </ToolWorkspace>
  );
}
