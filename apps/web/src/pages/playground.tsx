import React, { useState, useCallback, useRef, useMemo } from "react";
import {
  usePlaygroundExtract,
  useListSchemas,
  getSchema as fetchSchema,
  useListSavedSchemas,
  useCreateSavedSchema,
  getListSavedSchemasQueryKey,
  useListSamples,
  useGetRuntimeConfig,
  type Sample,
} from "@workspace/api-client-react";
import { motion, useReducedMotion } from "framer-motion";
import { PipelineView } from "@/components/pipeline/PipelineView";
import { SamplePage } from "@/components/pipeline/SamplePage";
import { outcomeOf } from "@/lib/outcome";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Save } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { UploadCloud, File, X, Copy, Check, CheckCircle2, Play, Loader2, AlertCircle, FileJson, Clock, Terminal, ShieldCheck, ShieldAlert, ShieldOff, Inbox } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { CodeBlock } from "@/components/ui/code-block";

import { Switch } from "@/components/ui/switch";

type PlaygroundExtractBodyDocumentType =
  | "lease"
  | "invoice"
  | "receipt"
  | "contract"
  | "bank_statement"
  | "trade_confirmation"
  | "auto";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

const outcomeLabel: Record<Sample["expected"], { text: string; className: string }> = {
  valid: { text: "Passes first read", className: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  retried: { text: "Fixed on retry", className: "border-sky-200 bg-sky-50 text-sky-700" },
  review: { text: "Goes to review", className: "border-amber-200 bg-amber-50 text-amber-700" },
};

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file"));
    reader.readAsDataURL(blob);
  });
}

function SamplePicker({
  onRun,
  busyId,
  selectedId,
  disabled,
}: {
  onRun: (sample: Sample) => void;
  busyId: string | null;
  selectedId: string | null;
  disabled: boolean;
}) {
  const { data: samples } = useListSamples();
  const reduce = useReducedMotion() ?? false;
  if (!samples || samples.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Run a sample</CardTitle>
        <CardDescription>
          Three made-up PDFs, each with its own schema. One click loads the file and the schema and runs it.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-3">
        {samples.map((sample, i) => {
          const label = outcomeLabel[sample.expected];
          const selected = selectedId === sample.id;
          return (
            <motion.button
              key={sample.id}
              type="button"
              data-testid={`sample-${sample.id}`}
              aria-pressed={selected}
              disabled={disabled}
              onClick={() => onRun(sample)}
              initial={reduce ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: reduce ? 0 : i * 0.06, duration: 0.3 }}
              whileHover={reduce || disabled ? undefined : { y: -2 }}
              whileTap={reduce || disabled ? undefined : { scale: 0.98 }}
              className={`group flex flex-col items-start gap-2 rounded-lg border p-3 text-left transition-colors hover:border-primary/50 hover:bg-primary/5 disabled:cursor-not-allowed ${
                selected
                  ? "border-primary bg-primary/5 ring-2 ring-primary/25"
                  : "border-border bg-muted/20 disabled:opacity-60"
              }`}
            >
              <span className="flex w-full items-center justify-between gap-2">
                <span className="text-sm font-medium text-foreground">{sample.title}</span>
                {busyId === sample.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                ) : selected ? (
                  <CheckCircle2 className="h-4 w-4 text-primary" aria-label="Loaded" />
                ) : (
                  <Play className="h-3.5 w-3.5 text-muted-foreground transition-colors group-hover:text-primary" />
                )}
              </span>
              <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${label.className}`}>
                {label.text}
              </span>
              <span className="text-xs text-muted-foreground">{sample.summary}</span>
            </motion.button>
          );
        })}
      </CardContent>
    </Card>
  );
}

/**
 * Renders a small Select that lists the built-in JSON Schemas
 * (`GET /api/schemas`) and, on pick, fetches the full schema body
 * (`GET /api/schemas/:name`) and hands it to the parent so it can prefill
 * the schema textarea. Kept separate from the Playground component to keep
 * the latter focused on extraction state.
 */
function SampleSchemaPicker({ onPick }: { onPick: (schema: Record<string, unknown>) => void }) {
  const { toast } = useToast();
  const { data: schemas, isLoading } = useListSchemas();
  const [loadingName, setLoadingName] = useState<string | null>(null);

  const handlePick = async (name: string) => {
    setLoadingName(name);
    try {
      // The generated client narrows the path param to a literal union — cast
      // because the value comes from the dynamic /api/schemas listing.
      const entry = await fetchSchema(name as Parameters<typeof fetchSchema>[0]);
      onPick(entry.schema as Record<string, unknown>);
      toast({ title: "Loaded sample schema", description: `Inserted the "${entry.title}" schema.` });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load sample schema";
      toast({ title: "Couldn't load schema", description: message, variant: "destructive" });
    } finally {
      setLoadingName(null);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Select
        value=""
        disabled={isLoading || !schemas || schemas.length === 0 || loadingName !== null}
        onValueChange={handlePick}
      >
        <SelectTrigger className="h-8 text-xs w-[220px]">
          <SelectValue placeholder={isLoading ? "Loading samples…" : "Load sample schema"} />
        </SelectTrigger>
        <SelectContent>
          {(schemas ?? []).map((s) => (
            <SelectItem key={s.name} value={s.name}>
              {s.title}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {loadingName && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
    </div>
  );
}

/**
 * Lets the user pick from their personal saved schemas (CRUD'd on the
 * /schemas page). Hidden when the user has none — keeps the toolbar clean
 * for first-time visitors who haven't saved anything yet.
 */
function SavedSchemaPicker({ onPick }: { onPick: (schema: Record<string, unknown>) => void }) {
  const { data: schemas, isLoading } = useListSavedSchemas();
  if (!isLoading && (!schemas || schemas.length === 0)) return null;
  return (
    <Select
      value=""
      disabled={isLoading || !schemas}
      onValueChange={(id) => {
        const found = schemas?.find((s) => s.id === id);
        if (found) onPick(found.schemaJson as Record<string, unknown>);
      }}
    >
      <SelectTrigger className="h-8 text-xs w-[200px]">
        <SelectValue placeholder={isLoading ? "Loading…" : "My schemas"} />
      </SelectTrigger>
      <SelectContent>
        {(schemas ?? []).map((s) => (
          <SelectItem key={s.id} value={s.id}>
            {s.isFavorite ? "★ " : ""}
            {s.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Pops a small dialog to save the currently-typed schema JSON as a reusable
 * library entry. Disabled if the schema is empty or has a JSON error so we
 * never persist invalid JSON.
 */
function SaveSchemaButton({
  schemaJsonStr,
  schemaError,
}: {
  schemaJsonStr: string;
  schemaError: string;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const createMut = useCreateSavedSchema();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const trimmed = schemaJsonStr.trim();
  const disabled = !trimmed || !!schemaError;

  const handleSave = () => {
    if (!name.trim()) {
      toast({ title: "Name required", variant: "destructive" });
      return;
    }
    let schemaJson: Record<string, unknown>;
    try {
      schemaJson = JSON.parse(schemaJsonStr);
    } catch {
      toast({ title: "Invalid schema JSON", variant: "destructive" });
      return;
    }
    createMut.mutate(
      {
        data: {
          name: name.trim(),
          description: description.trim() || null,
          schemaJson,
        },
      },
      {
        onSuccess: () => {
          toast({ title: "Schema saved", description: `"${name.trim()}" is now in My Schemas.` });
          qc.invalidateQueries({ queryKey: getListSavedSchemasQueryKey() });
          setOpen(false);
          setName("");
          setDescription("");
        },
        onError: (err) =>
          toast({
            title: "Save failed",
            description: err instanceof Error ? err.message : "Try again",
            variant: "destructive",
          }),
      },
    );
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 text-xs"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <Save className="h-3.5 w-3.5 mr-1" /> Save schema
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save schema</DialogTitle>
            <DialogDescription>
              Save this schema to reuse from the Playground, Bulk Upload, and your API calls.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="save-name">Name</Label>
              <Input
                id="save-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                placeholder="Vendor Invoice v2"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="save-desc">Description (optional)</Label>
              <Input
                id="save-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={280}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={createMut.isPending}>
              {createMut.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function Playground() {
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [base64, setBase64] = useState<string>("");
  const [docType, setDocType] = useState<PlaygroundExtractBodyDocumentType>("auto");
  const [schemaJsonStr, setSchemaJsonStr] = useState<string>("");
  const [schemaError, setSchemaError] = useState<string>("");
  
  const [viewRaw, setViewRaw] = useState(false);
  const [copied, setCopied] = useState(false);
  const [curlCopied, setCurlCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const apiBase = useMemo(
    () =>
      typeof window !== "undefined"
        ? `${window.location.origin}/api`
        : "https://your-host/api",
    [],
  );

  const curlSnippet = useMemo(() => {
    const lines: string[] = [];
    lines.push(`curl -X POST '${apiBase}/v1/extract' \\`);
    lines.push(`  -H 'Authorization: Bearer sk_test_...' \\`);
    lines.push(
      `  -F 'file=@${file?.name ?? "your-document.pdf"};type=application/pdf'`,
    );
    if (docType && docType !== "auto") {
      lines[lines.length - 1] += " \\";
      lines.push(`  -F 'documentType=${docType}'`);
    }
    if (schemaJsonStr.trim() && !schemaError) {
      const compact = (() => {
        try {
          return JSON.stringify(JSON.parse(schemaJsonStr));
        } catch {
          return schemaJsonStr.trim();
        }
      })();
      const escaped = compact.replace(/'/g, `'\\''`);
      lines[lines.length - 1] += " \\";
      lines.push(`  -F 'schema=${escaped}'`);
    }
    return lines.join("\n");
  }, [apiBase, file?.name, docType, schemaJsonStr, schemaError]);

  const handleCopyCurl = () => {
    navigator.clipboard.writeText(curlSnippet);
    setCurlCopied(true);
    setTimeout(() => setCurlCopied(false), 2000);
    toast({ title: "cURL copied", description: "Snippet copied to clipboard." });
  };

  const extractMutation = usePlaygroundExtract();
  const { data: runtime } = useGetRuntimeConfig();
  const [busySample, setBusySample] = useState<string | null>(null);
  const [selectedSample, setSelectedSample] = useState<string | null>(null);
  const [runCount, setRunCount] = useState(0);
  // The JSON waits until the pipeline has played its last step.
  const [pipelineDone, setPipelineDone] = useState(false);
  const [pipelineStep, setPipelineStep] = useState(0);
  const handlePipelineFinished = useCallback(() => setPipelineDone(true), []);
  const outputRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion() ?? false;

  // On a phone the Output card can sit below the fold, so a tap on a sample
  // would look like it did nothing. Bring the card up unless it is already
  // near the top of the screen.
  const revealOutput = () => {
    const el = outputRef.current;
    if (!el) return;
    const { top } = el.getBoundingClientRect();
    // Only move the page when most of the output would be out of sight, which
    // on a phone is every time and on a desktop is almost never.
    if (top >= 0 && top < window.innerHeight * 0.6) return;
    el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  };

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const droppedFile = e.dataTransfer.files[0];
    processFile(droppedFile);
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      processFile(selectedFile);
    }
  };

  const processFile = (f: File) => {
    if (f.type !== "application/pdf") {
      toast({ title: "Invalid file type", description: "Only PDF files are supported.", variant: "destructive" });
      return;
    }
    if (f.size > 10 * 1024 * 1024) {
      toast({ title: "File too large", description: "Maximum file size is 10MB.", variant: "destructive" });
      return;
    }
    
    setFile(f);
    setSelectedSample(null);
    
    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result as string;
      // Strip data URL prefix
      const b64 = result.replace(/^data:application\/pdf;base64,/, "");
      setBase64(b64);
    };
    reader.readAsDataURL(f);
  };

  const clearFile = () => {
    setFile(null);
    setBase64("");
    setSelectedSample(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSchemaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setSchemaJsonStr(val);
    if (!val) {
      setSchemaError("");
      return;
    }
    try {
      JSON.parse(val);
      setSchemaError("");
    } catch (err) {
      setSchemaError("Invalid JSON");
    }
  };

  const runExtraction = (
    filename: string,
    fileBase64: string,
    documentType: PlaygroundExtractBodyDocumentType,
    schemaJson: Record<string, unknown> | null,
  ) => {
    setRunCount((n) => n + 1);
    setPipelineDone(false);
    extractMutation.mutate({
      data: {
        filename,
        fileBase64,
        documentType,
        ...(schemaJson ? { schemaJson } : {})
      }
    }, {
      onError: (err: unknown) => {
        const message = err instanceof Error ? err.message : "Something went wrong during extraction";
        toast({
          title: "Extraction failed",
          description: message,
          variant: "destructive"
        });
      }
    });
  };

  const handleExtract = () => {
    if (!file || !base64) return;

    let parsedSchema = null;
    if (schemaJsonStr) {
      try {
        parsedSchema = JSON.parse(schemaJsonStr);
      } catch (err) {
        toast({ title: "Invalid schema", description: "The schema is not valid JSON.", variant: "destructive" });
        return;
      }
    }
    runExtraction(file.name, base64, docType, parsedSchema);
    revealOutput();
  };

  const runSample = async (sample: Sample) => {
    setBusySample(sample.id);
    setSelectedSample(sample.id);
    revealOutput();
    try {
      const [pdfRes, schemaEntry] = await Promise.all([
        fetch(`${basePath}/api/samples/${sample.id}/pdf`),
        fetchSchema(sample.schemaName as Parameters<typeof fetchSchema>[0]),
      ]);
      if (!pdfRes.ok) throw new Error(`Could not load ${sample.filename} (HTTP ${pdfRes.status})`);
      const blob = await pdfRes.blob();
      const b64 = await blobToBase64(blob);
      const schema = schemaEntry.schema as Record<string, unknown>;
      const type = sample.documentType as PlaygroundExtractBodyDocumentType;
      setFile(new window.File([blob], sample.filename, { type: "application/pdf" }));
      setBase64(b64);
      setDocType(type);
      setSchemaJsonStr(JSON.stringify(schema, null, 2));
      setSchemaError("");
      runExtraction(sample.filename, b64, type, schema);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not load the sample";
      toast({ title: "Sample failed to load", description: message, variant: "destructive" });
    } finally {
      setBusySample(null);
    }
  };

  const handleCopy = () => {
    if (extractMutation.data?.result) {
      navigator.clipboard.writeText(JSON.stringify(extractMutation.data.result, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast({ title: "Copied", description: "JSON copied to clipboard." });
    }
  };

  return (
    <div className="space-y-6 max-w-full h-full flex flex-col">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Playground</h1>
        <p className="text-muted-foreground mt-1">
          Send a PDF and a JSON Schema. Watch the answer get checked, retried, or sent to a person.
        </p>
      </div>

      <SamplePicker
        onRun={runSample}
        busyId={busySample}
        selectedId={selectedSample}
        disabled={extractMutation.isPending || busySample !== null}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 flex-1 items-start">
        {/* Left Column: Configuration */}
        <div className="space-y-6 flex flex-col min-w-0">
          <Card>
            <CardHeader>
              <CardTitle>Document</CardTitle>
              <CardDescription>Or upload your own PDF. Your own files need a real model (OPENAI_API_KEY).</CardDescription>
            </CardHeader>
            <CardContent>
              {!file ? (
                <div className="space-y-3">
                  <div
                    className="border-2 border-dashed border-border rounded-lg p-12 text-center hover:bg-muted/50 transition-colors cursor-pointer"
                    onDragOver={handleDragOver}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <UploadCloud className="h-10 w-10 text-muted-foreground mx-auto mb-4" />
                    <h3 className="font-medium text-foreground mb-1">Click or drag and drop</h3>
                    <p className="text-sm text-muted-foreground">PDF only, up to 10 MB</p>
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleFileChange}
                      accept="application/pdf"
                      className="hidden"
                    />
                  </div>
                </div>
              ) : (
                <>
                <div className="border border-border rounded-lg p-4 flex items-center justify-between bg-muted/30">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-10 w-10 bg-primary/10 rounded flex items-center justify-center shrink-0">
                      <File className="h-5 w-5 text-primary" />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="font-medium text-sm truncate" title={file.name}>{file.name}</span>
                      <span className="text-xs text-muted-foreground">{formatSize(file.size)}</span>
                    </div>
                  </div>
                  <Button variant="ghost" size="icon" onClick={clearFile} aria-label="Remove file" className="shrink-0 text-muted-foreground hover:text-destructive">
                    <X className="h-4 w-4" />
                  </Button>
                </div>
                {selectedSample && (
                  <SamplePage
                    sample={selectedSample}
                    reading={extractMutation.isPending}
                    attempts={extractMutation.data?.attempts ?? []}
                    step={pipelineStep}
                  />
                )}
                </>
              )}
            </CardContent>
          </Card>

          <Card className="flex-1 flex flex-col">
            <CardHeader>
              <CardTitle>Settings</CardTitle>
              <CardDescription>Document type and the schema the answer has to match.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 flex-1 flex flex-col">
              <div className="space-y-2">
                <Label htmlFor="docType">Document type</Label>
                <Select value={docType} onValueChange={(v) => setDocType(v as PlaygroundExtractBodyDocumentType)}>
                  <SelectTrigger id="docType">
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Auto-detect</SelectItem>
                    <SelectItem value="invoice">Invoice</SelectItem>
                    <SelectItem value="receipt">Receipt</SelectItem>
                    <SelectItem value="lease">Lease</SelectItem>
                    <SelectItem value="contract">Contract</SelectItem>
                    <SelectItem value="bank_statement">Bank statement</SelectItem>
                    <SelectItem value="trade_confirmation">Trade confirmation</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2 flex-1 flex flex-col">
                <div className="flex items-center justify-between">
                  <Label htmlFor="schema">JSON Schema (optional)</Label>
                  {schemaError && <span className="text-xs text-destructive">{schemaError}</span>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <SavedSchemaPicker onPick={(schema) => {
                    const pretty = JSON.stringify(schema, null, 2);
                    setSchemaJsonStr(pretty);
                    setSchemaError("");
                  }} />
                  <SampleSchemaPicker onPick={(schema) => {
                    const pretty = JSON.stringify(schema, null, 2);
                    setSchemaJsonStr(pretty);
                    setSchemaError("");
                  }} />
                  <SaveSchemaButton
                    schemaJsonStr={schemaJsonStr}
                    schemaError={schemaError}
                  />
                </div>
                <Textarea 
                  id="schema" 
                  placeholder='{&#10;  "invoice_number": "string",&#10;  "total": "number"&#10;}'
                  className={`font-mono text-sm resize-none flex-1 min-h-[150px] ${schemaError ? 'border-destructive focus-visible:ring-destructive' : ''}`}
                  value={schemaJsonStr}
                  onChange={handleSchemaChange}
                />
                <p className="text-xs text-muted-foreground">
                  The shape of the data you want back. Draft-07 and 2020-12 schemas are checked; anything else is sent to the model as a hint.
                </p>
              </div>
            </CardContent>
            <CardFooter className="pt-4 border-t border-border">
              <Button 
                onClick={handleExtract} 
                disabled={!file || extractMutation.isPending || !!schemaError}
                className="w-full"
              >
                {extractMutation.isPending ? (
                  <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Running</>
                ) : (
                  <><Play className="mr-2 h-4 w-4" /> Run extraction</>
                )}
              </Button>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div className="flex items-center gap-2">
                <Terminal className="h-4 w-4 text-muted-foreground" />
                <div>
                  <CardTitle className="text-base">As cURL</CardTitle>
                  <CardDescription className="text-xs">
                    Swap sk_test_... for a key from the API keys page.
                  </CardDescription>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={handleCopyCurl}
                data-testid="button-copy-curl"
              >
                {curlCopied ? (
                  <Check className="h-4 w-4 mr-2 text-green-500" />
                ) : (
                  <Copy className="h-4 w-4 mr-2" />
                )}
                Copy
              </Button>
            </CardHeader>
            <CardContent>
              <pre className="bg-[#1E1E1E] text-gray-300 text-xs font-mono p-3 rounded-md border border-border overflow-x-auto leading-relaxed">
                {curlSnippet}
              </pre>
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Output */}
        <Card
          ref={outputRef}
          className="order-first flex scroll-mt-20 flex-col min-h-[280px] lg:order-none lg:min-h-[500px] lg:sticky lg:top-4 lg:self-start"
          data-testid="output-card"
        >
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 border-b pb-4">
            <div>
              <CardTitle>Output</CardTitle>
              <CardDescription>What happened, step by step, then the JSON.</CardDescription>
            </div>
            {!extractMutation.isPending && pipelineDone && extractMutation.data?.result && (
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2">
                  <Label htmlFor="view-raw" className="text-xs font-normal">Raw</Label>
                  <Switch id="view-raw" checked={viewRaw} onCheckedChange={setViewRaw} />
                </div>
                <Button variant="outline" size="sm" onClick={handleCopy}>
                  {copied ? <Check className="h-4 w-4 mr-2 text-green-500" /> : <Copy className="h-4 w-4 mr-2" />}
                  Copy
                </Button>
              </div>
            )}
          </CardHeader>

          <CardContent className="flex-1 p-0 flex flex-col">
            {extractMutation.isPending || extractMutation.data ? (
              <>
                <div className="border-b p-4 md:p-5">
                  {!extractMutation.isPending && extractMutation.data?.status === "error" ? (
                    <div className="text-destructive flex items-start gap-2 p-4 bg-destructive/10 rounded-md">
                      <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="font-medium">Extraction failed</h4>
                        <p className="text-sm mt-1">{extractMutation.data.errorMessage}</p>
                      </div>
                    </div>
                  ) : (
                    <PipelineView
                      running={extractMutation.isPending}
                      attempts={extractMutation.data?.attempts ?? []}
                      outcome={outcomeOf(extractMutation.data?.attempts ?? [], extractMutation.data?.reviewStatus)}
                      filename={file?.name ?? "document.pdf"}
                      replayKey={runCount}
                      onFinished={handlePipelineFinished}
                      onStep={setPipelineStep}
                    />
                  )}
                </div>
                {!extractMutation.isPending && extractMutation.data && extractMutation.data.status !== "error" && pipelineDone && (
                  <>
                    {extractMutation.data.schemaValid === null && schemaJsonStr.trim() && (
                      <div className="flex items-center gap-2 border-b px-4 py-2 text-xs text-muted-foreground">
                        <ShieldOff className="h-3.5 w-3.5 shrink-0" />
                        <span>This schema is shorthand, not JSON Schema, so it was sent as a hint and not checked.</span>
                      </div>
                    )}
                    {extractMutation.data.reviewStatus && (
                      <div className="flex items-center gap-2 border-b bg-amber-50 px-4 py-2 text-xs text-amber-800">
                        <Inbox className="h-3.5 w-3.5 shrink-0" />
                        <span>Below is the model's last answer. A reviewer can correct it before it counts.</span>
                      </div>
                    )}
                    <motion.div
                      key={runCount}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.3 }}
                      className="flex-1 overflow-auto bg-[#1E1E1E] p-4 max-h-[460px]"
                    >
                      {viewRaw ? (
                        <pre className="text-sm font-mono text-gray-300">{JSON.stringify(extractMutation.data.result, null, 2)}</pre>
                      ) : (
                        <CodeBlock
                          language="json"
                          value={JSON.stringify(extractMutation.data.result, null, 2)}
                          className="border-0 rounded-none h-full bg-transparent [&_pre]:!bg-transparent"
                        />
                      )}
                    </motion.div>
                    <div className="bg-card border-t p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <div className="flex flex-wrap gap-4">
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" /> {extractMutation.data.latencyMs} ms
                        </span>
                        <span className="flex items-center gap-1">
                          <File className="h-3 w-3" /> {extractMutation.data.pages} page{extractMutation.data.pages > 1 ? "s" : ""}
                        </span>
                        {extractMutation.data.schemaValid === true && (
                          <span className="flex items-center gap-1"><ShieldCheck className="h-3 w-3 text-green-500" /> schema ok</span>
                        )}
                        {extractMutation.data.schemaValid === false && (
                          <span className="flex items-center gap-1"><ShieldAlert className="h-3 w-3 text-amber-500" /> schema mismatch</span>
                        )}
                        {extractMutation.data.model && <span className="font-mono">model: {extractMutation.data.model}</span>}
                      </div>
                      <div className="font-medium text-foreground">
                        {extractMutation.data.costCents === 0 ? (
                          <span className="text-amber-700">Not billed</span>
                        ) : runtime && !runtime.billing ? (
                          <span title="Billing is off. This comes out of the made-up demo balance and nothing is charged.">
                            {(extractMutation.data.costCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })} of demo credit
                          </span>
                        ) : (
                          (extractMutation.data.costCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })
                        )}
                      </div>
                    </div>
                  </>
                )}
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground p-8 text-center">
                <FileJson className="h-14 w-14 mb-4 opacity-30" />
                <p className="font-medium">Pick a sample or upload a PDF</p>
                <p className="text-sm mt-1 max-w-xs">Each step shows up here as it happens: read, check, retry, then done or review.</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
