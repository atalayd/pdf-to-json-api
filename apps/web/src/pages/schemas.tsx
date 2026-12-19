import React, { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListSavedSchemas,
  useCreateSavedSchema,
  useUpdateSavedSchema,
  useDeleteSavedSchema,
  useInferSchemaFromPdf,
  useGetRuntimeConfig,
  getListSavedSchemasQueryKey,
  type SavedSchema,
} from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { format, parseISO } from "date-fns";
import { FileJson, Plus, Star, Trash2, Pencil, Loader2, Sparkles } from "lucide-react";

type EditState =
  | { mode: "create"; initialName?: string; initialSchemaText?: string; initialDescription?: string }
  | { mode: "edit"; schema: SavedSchema }
  | null;

// A JSON Schema lists its fields under `properties`; a shorthand schema is
// the field map itself.
function fieldCount(schema: unknown): number {
  if (!schema || typeof schema !== "object") return 0;
  const props = (schema as { properties?: unknown }).properties;
  const fields = props && typeof props === "object" ? props : schema;
  return Object.keys(fields).length;
}

export function SavedSchemas() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: schemas, isLoading } = useListSavedSchemas();
  const createMut = useCreateSavedSchema();
  const updateMut = useUpdateSavedSchema();
  const deleteMut = useDeleteSavedSchema();
  const inferMut = useInferSchemaFromPdf();
  const { data: runtime } = useGetRuntimeConfig();
  // The mock model only knows the three samples, so it cannot draft a schema.
  const canInfer = runtime?.model === "openai";
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const [editState, setEditState] = useState<EditState>(null);
  const [deleteTarget, setDeleteTarget] = useState<SavedSchema | null>(null);

  const handleInferFile = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      toast({
        title: "File too large",
        description: "PDFs must be 10 MB or smaller.",
        variant: "destructive",
      });
      return;
    }
    const fileBase64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result;
        if (typeof result !== "string") {
          reject(new Error("Could not read file"));
          return;
        }
        // Strip the "data:...;base64," prefix.
        const comma = result.indexOf(",");
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = () => reject(reader.error ?? new Error("Read failed"));
      reader.readAsDataURL(file);
    });

    inferMut.mutate(
      { data: { filename: file.name, fileBase64 } },
      {
        onSuccess: (data) => {
          toast({
            title: "Schema drafted",
            description: `Used ${(data.costCents / 100).toFixed(2)}¢ of credit. Review and save.`,
          });
          setEditState({
            mode: "create",
            initialName: data.suggestedName,
            initialDescription: `Inferred from ${file.name}`,
            initialSchemaText: JSON.stringify(data.schemaJson, null, 2),
          });
        },
        onError: (err) =>
          toast({
            title: "Schema inference failed",
            description: err instanceof Error ? err.message : "Try another PDF",
            variant: "destructive",
          }),
      },
    );
  };

  const invalidate = () =>
    qc.invalidateQueries({ queryKey: getListSavedSchemasQueryKey() });

  const handleToggleFavorite = (schema: SavedSchema) => {
    updateMut.mutate(
      { id: schema.id, data: { isFavorite: !schema.isFavorite } },
      {
        onSuccess: () => invalidate(),
        onError: (err) =>
          toast({
            title: "Update failed",
            description: err instanceof Error ? err.message : "Try again",
            variant: "destructive",
          }),
      },
    );
  };

  const handleDelete = () => {
    if (!deleteTarget) return;
    deleteMut.mutate(
      { id: deleteTarget.id },
      {
        onSuccess: () => {
          toast({ title: "Schema deleted" });
          setDeleteTarget(null);
          invalidate();
        },
        onError: (err) =>
          toast({
            title: "Delete failed",
            description: err instanceof Error ? err.message : "Try again",
            variant: "destructive",
          }),
      },
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Saved Schemas
          </h1>
          <p className="text-muted-foreground mt-1">
            Reusable JSON Schemas for the Playground, bulk runs, and your API
            calls. Up to 100 per workspace.
          </p>
        </div>
        <div className="flex flex-col gap-1.5 sm:shrink-0 sm:items-end">
          <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleInferFile(f);
                if (fileInputRef.current) fileInputRef.current.value = "";
              }}
            />
            <Button
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
              disabled={inferMut.isPending || !canInfer}
              title="Upload a sample PDF and let the model draft a JSON Schema"
            >
              {inferMut.isPending ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4 mr-2" />
              )}
              Infer from PDF
            </Button>
            <Button onClick={() => setEditState({ mode: "create" })}>
              <Plus className="h-4 w-4 mr-2" /> New schema
            </Button>
          </div>
          {runtime && !canInfer && (
            <p className="text-xs text-muted-foreground">
              Infer from PDF needs a real model. Set OPENAI_API_KEY to use it.
            </p>
          )}
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6 space-y-3">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : schemas && schemas.length > 0 ? (
            <ul className="divide-y">
              {schemas.map((s) => (
                <li
                  key={s.id}
                  className="flex items-center gap-4 px-4 py-3 hover:bg-muted/30"
                >
                  <button
                    onClick={() => handleToggleFavorite(s)}
                    className="shrink-0 text-muted-foreground hover:text-amber-400"
                    title={s.isFavorite ? "Unfavorite" : "Favorite"}
                  >
                    <Star
                      className={`h-4 w-4 ${
                        s.isFavorite ? "fill-amber-400 text-amber-400" : ""
                      }`}
                    />
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium break-words line-clamp-2" title={s.name}>
                        {s.name}
                      </span>
                      <Badge variant="outline" className="hidden sm:inline-flex font-mono text-[10px]">
                        {fieldCount(s.schemaJson)}{" "}
                        {fieldCount(s.schemaJson) === 1 ? "field" : "fields"}
                      </Badge>
                    </div>
                    {/* On a phone the field count and date share a second line,
                        so the name gets the whole first one. */}
                    <p className="text-xs text-muted-foreground mt-0.5 sm:hidden">
                      {fieldCount(s.schemaJson)}{" "}
                      {fieldCount(s.schemaJson) === 1 ? "field" : "fields"} ·{" "}
                      {format(parseISO(s.updatedAt), "MMM d")}
                    </p>
                    {s.description && (
                      <p className="text-xs text-muted-foreground truncate mt-0.5">
                        {s.description}
                      </p>
                    )}
                  </div>
                  <span className="hidden sm:inline text-xs text-muted-foreground whitespace-nowrap">
                    {format(parseISO(s.updatedAt), "MMM d")}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setEditState({ mode: "edit", schema: s })}
                      title="Edit"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setDeleteTarget(s)}
                      title="Delete"
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="text-center py-20 flex flex-col items-center">
              <FileJson className="h-12 w-12 text-muted-foreground/30 mb-4" />
              <h3 className="text-lg font-medium">No saved schemas yet</h3>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm">
                Save a schema once and reuse it from the Playground, Bulk
                Upload, and your API calls.
              </p>
              <Button
                className="mt-6"
                onClick={() => setEditState({ mode: "create" })}
              >
                <Plus className="h-4 w-4 mr-2" /> Create your first schema
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <SchemaEditorDialog
        state={editState}
        onClose={() => setEditState(null)}
        onSaved={() => {
          setEditState(null);
          invalidate();
        }}
        createMut={createMut}
        updateMut={updateMut}
      />

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this schema?</AlertDialogTitle>
            <AlertDialogDescription>
              "{deleteTarget?.name}" will be permanently removed. Past
              extractions that referenced it are unaffected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive hover:bg-destructive/90"
            >
              {deleteMut.isPending && (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              )}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// A real JSON Schema, so saving the starter as is gives a schema that is
// checked. A plain field map would only be passed to the model as a hint.
const STARTER_SCHEMA = JSON.stringify(
  {
    type: "object",
    properties: {
      invoiceNumber: { type: "string" },
      totalAmount: { type: "number" },
    },
    required: ["invoiceNumber", "totalAmount"],
  },
  null,
  2,
);

function SchemaEditorDialog({
  state,
  onClose,
  onSaved,
  createMut,
  updateMut,
}: {
  state: EditState;
  onClose: () => void;
  onSaved: () => void;
  createMut: ReturnType<typeof useCreateSavedSchema>;
  updateMut: ReturnType<typeof useUpdateSavedSchema>;
}) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [schemaText, setSchemaText] = useState("");
  const [jsonError, setJsonError] = useState("");

  // Reset form when the dialog opens with new state.
  React.useEffect(() => {
    if (!state) return;
    if (state.mode === "create") {
      setName(state.initialName ?? "");
      setDescription(state.initialDescription ?? "");
      setSchemaText(state.initialSchemaText ?? STARTER_SCHEMA);
      setJsonError("");
    } else {
      setName(state.schema.name);
      setDescription(state.schema.description ?? "");
      setSchemaText(JSON.stringify(state.schema.schemaJson, null, 2));
      setJsonError("");
    }
  }, [state]);

  const onSchemaChange = (v: string) => {
    setSchemaText(v);
    if (!v.trim()) {
      setJsonError("Schema cannot be empty");
      return;
    }
    try {
      const parsed = JSON.parse(v);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        setJsonError("Schema must be a JSON object");
      } else {
        setJsonError("");
      }
    } catch {
      setJsonError("Invalid JSON");
    }
  };

  const isPending = createMut.isPending || updateMut.isPending;

  const handleSave = () => {
    if (!state) return;
    if (!name.trim()) {
      toast({ title: "Name required", variant: "destructive" });
      return;
    }
    let schemaJson: Record<string, unknown>;
    try {
      schemaJson = JSON.parse(schemaText);
    } catch {
      setJsonError("Invalid JSON");
      return;
    }
    if (typeof schemaJson !== "object" || schemaJson === null || Array.isArray(schemaJson)) {
      setJsonError("Schema must be a JSON object");
      return;
    }

    const payload = {
      name: name.trim(),
      description: description.trim() || null,
      schemaJson,
    };

    const onError = (err: unknown) =>
      toast({
        title: "Save failed",
        description: err instanceof Error ? err.message : "Try again",
        variant: "destructive",
      });

    if (state.mode === "create") {
      createMut.mutate(
        { data: payload },
        {
          onSuccess: () => {
            toast({ title: "Schema saved" });
            onSaved();
          },
          onError,
        },
      );
    } else {
      updateMut.mutate(
        { id: state.schema.id, data: payload },
        {
          onSuccess: () => {
            toast({ title: "Schema updated" });
            onSaved();
          },
          onError,
        },
      );
    }
  };

  return (
    <Dialog open={!!state} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {state?.mode === "edit" ? "Edit schema" : "New schema"}
          </DialogTitle>
          <DialogDescription>
            Saved schemas appear in the Playground picker and Bulk Upload runs.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="schema-name">Name</Label>
            <Input
              id="schema-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              placeholder="e.g. Vendor Invoice v2"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="schema-desc">Description (optional)</Label>
            <Input
              id="schema-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={280}
              placeholder="Used for the AP automation pipeline"
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="schema-json">JSON Schema</Label>
              {jsonError && (
                <span className="text-xs text-destructive">{jsonError}</span>
              )}
            </div>
            <Textarea
              id="schema-json"
              value={schemaText}
              onChange={(e) => onSchemaChange(e.target.value)}
              className={`font-mono text-sm min-h-[260px] ${
                jsonError ? "border-destructive" : ""
              }`}
            />
            <p className="text-xs text-muted-foreground">
              Only a real JSON Schema (draft-07 or 2020-12) is checked. A plain
              field list such as <code>{'{"total": "number"}'}</code> goes to the
              model as a hint and is never checked.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={isPending || !!jsonError}>
            {isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {state?.mode === "edit" ? "Save changes" : "Create schema"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
