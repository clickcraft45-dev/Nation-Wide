"use client";

import { DetailLayout } from "@/components/ui/detail-layout";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { useRef, useState, type SubmitEvent } from "react";
import { Paperclip, Send, X } from "lucide-react";
import { apiClient, errorMessage } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input, Label, FieldError } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";

interface FormState {
  to: string;
  subject: string;
  body: string;
  replyTo: string;
}

// Matches what the server accepts: the mail provider refuses more than about 4 MB in one message.
const MAX_FILES = 5;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024;
const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.csv,.txt";

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

const EMPTY: FormState = { to: "", subject: "", body: "", replyTo: "" };

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/**
 * One-off email from the operations team. The body is plain text, rendered into the same
 * branded shell as every automated message, so a manual note does not arrive looking like a
 * different company wrote it.
 */
export default function AdminMailPage() {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<Partial<FormState>>({});
  const [isSending, setIsSending] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const { showToast } = useToast();
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);

  function addFiles(picked: FileList | null) {
    if (!picked) return;
    const next = [...files, ...Array.from(picked)];
    if (next.length > MAX_FILES) {
      setFileError(`At most ${MAX_FILES} files.`);
    } else if (next.reduce((sum, f) => sum + f.size, 0) > MAX_TOTAL_BYTES) {
      setFileError("The files add up to more than 4 MB.");
    } else {
      setFileError(null);
      setFiles(next);
    }
    // Lets the same file be picked again after it was removed.
    if (fileInput.current) fileInput.current.value = "";
  }

  function validate(): boolean {
    const next: Partial<FormState> = {};
    if (!isValidEmail(form.to)) next.to = "Enter a valid recipient address.";
    if (!form.subject.trim()) next.subject = "Subject is required.";
    if (!form.body.trim()) next.body = "Write something to send.";
    if (form.replyTo.trim() && !isValidEmail(form.replyTo)) {
      next.replyTo = "Enter a valid reply-to address, or leave it blank.";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (!validate()) return;

    setIsSending(true);
    try {
      const data = new FormData();
      data.append("to", form.to.trim());
      data.append("subject", form.subject.trim());
      data.append("body", form.body);
      if (form.replyTo.trim()) data.append("replyTo", form.replyTo.trim());
      for (const file of files) data.append("files", file);
      await apiClient.postForm("/admin/mail/send", data);
      showToast({ variant: "success", title: `Email sent to ${form.to.trim()}` });
      // Clear only after a confirmed send — a failure must not lose what was typed.
      setForm(EMPTY);
      setFiles([]);
    } catch (err) {
      showToast({
        variant: "error",
        title: errorMessage(err, "Couldn't send the email."),
      });
    } finally {
      setIsSending(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold text-foreground">Send an email</h1>
        <p className="text-sm text-muted-foreground">
          Goes out from the NationWide address in the standard branded template. Sending cannot
          be undone.
        </p>
      </div>

      <DetailLayout
        aside={
          <Card>
            <CardHeader>
              <CardTitle>Preview</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="text-xs text-muted-foreground">
                To {form.to.trim() || "recipient"}
                {form.replyTo.trim() ? ` · replies to ${form.replyTo.trim()}` : ""}
                {files.length > 0 ? ` · ${files.length} attached` : ""}
              </p>
              <p className="font-semibold text-foreground text-balance">
                {form.subject.trim() || "Subject"}
              </p>
              <div className="space-y-3 border-t border-border pt-3 text-foreground">
                {form.body.trim() ? (
                  form.body
                    .trim()
                    .split(/\n\s*\n/)
                    .map((para, i) => (
                      <p key={i} className="whitespace-pre-line text-pretty">
                        {para}
                      </p>
                    ))
                ) : (
                  <p className="text-muted-foreground">Your message appears here as it will be laid out.</p>
                )}
              </div>
            </CardContent>
          </Card>
        }
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="to">To</Label>
            <Input
              id="to"
              type="email"
              placeholder="customer@example.com"
              value={form.to}
              onChange={(e) => setForm((f) => ({ ...f, to: e.target.value }))}
              error={Boolean(errors.to)}
            />
            {errors.to && <FieldError>{errors.to}</FieldError>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="subject">Subject</Label>
            <Input
              id="subject"
              value={form.subject}
              onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
              error={Boolean(errors.subject)}
            />
            {errors.subject && <FieldError>{errors.subject}</FieldError>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="body">Message</Label>
            <textarea
              id="body"
              rows={10}
              value={form.body}
              onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
              className={`w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                errors.body ? "border-danger-border" : "border-border"
              }`}
              placeholder={"Hello,\n\nBlank lines become paragraphs."}
            />
            {errors.body && <FieldError>{errors.body}</FieldError>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="replyTo">Reply-to (optional)</Label>
            <Input
              id="replyTo"
              type="email"
              placeholder="Leave blank to use the default no-reply address"
              value={form.replyTo}
              onChange={(e) => setForm((f) => ({ ...f, replyTo: e.target.value }))}
              error={Boolean(errors.replyTo)}
            />
            {errors.replyTo && <FieldError>{errors.replyTo}</FieldError>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="attachments">Attachments (optional)</Label>
            <input
              ref={fileInput}
              id="attachments"
              type="file"
              multiple
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => addFiles(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={files.length >= MAX_FILES}
              className="inline-flex min-h-10 w-full items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Paperclip className="h-4 w-4" aria-hidden />
              Attach files: PDF, image, Word, Excel, CSV or text
            </button>
            {files.length > 0 && (
              <ul className="space-y-1.5">
                {files.map((file, i) => (
                  <li
                    key={`${file.name}-${i}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm"
                  >
                    <span className="truncate text-foreground">
                      {file.name}
                      <span className="ml-2 text-xs text-muted-foreground">{formatSize(file.size)}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setFiles((all) => all.filter((_, j) => j !== i))}
                      className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={`Remove ${file.name}`}
                    >
                      <X className="h-4 w-4" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">
              Up to {MAX_FILES} files, 4 MB in total
              {files.length > 0 ? ` (${formatSize(totalBytes)} used)` : ""}.
            </p>
            {fileError && <FieldError>{fileError}</FieldError>}
          </div>

          <Button type="submit" size="lg" isLoading={isSending}>
            <Send className="mr-2 h-4 w-4" aria-hidden />
            {isSending ? "Sending…" : "Send email"}
          </Button>
        </form>
      </DetailLayout>
    </div>
  );
}
