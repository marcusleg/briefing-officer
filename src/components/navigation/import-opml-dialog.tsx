"use client";

import { importOpml } from "@/app/feed/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { OpmlImportResult } from "@/lib/opml";
import { LoaderCircle } from "lucide-react";
import { FormEvent, useRef, useState } from "react";

interface ImportOpmlDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ACCEPTED_TYPES = ".opml,.xml,text/xml,application/xml,text/x-opml";

const count = (n: number, singular: string, pluralForm = `${singular}s`) =>
  `${n} ${n === 1 ? singular : pluralForm}`;

const summarize = (result: Extract<OpmlImportResult, { ok: true }>) =>
  `Imported ${count(result.imported, "feed")}. ` +
  `Skipped ${result.skipped} you already had. ` +
  `${count(result.categoriesCreated, "category", "categories")} created.`;

/**
 * Titles of entries the import left out, under a heading. Renders nothing when
 * there are none.
 */
const SkippedFeeds = ({
  heading,
  titles,
}: {
  heading: string;
  titles: string[];
}) =>
  titles.length > 0 && (
    <div className="flex flex-col gap-1 text-sm">
      <p>{heading}</p>
      <ul className="text-muted-foreground list-disc pl-5">
        {titles.map((title, index) => (
          <li key={`${index}-${title}`}>{title}</li>
        ))}
      </ul>
    </div>
  );

/**
 * Controlled so it can live next to the menu that opens it rather than inside
 * it: a Radix dropdown unmounts its items when it closes, which would take a
 * dialog nested in a menu item down with it.
 */
const ImportOpmlDialog = ({ open, onOpenChange }: ImportOpmlDialogProps) => {
  const [file, setFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<OpmlImportResult | null>(null);
  // Identifies the current import so a dismissed dialog can ignore a result
  // that resolves after the reader has already walked away, rather than
  // showing a stale summary the next time the dialog opens.
  const requestRef = useRef(0);

  const handleOpenChange = (nextOpen: boolean) => {
    onOpenChange(nextOpen);
    if (!nextOpen) {
      requestRef.current += 1;
      setFile(null);
      setResult(null);
      setImporting(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file) {
      return;
    }

    const token = ++requestRef.current;
    setImporting(true);
    setResult(null);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const outcome = await importOpml(formData);
      if (requestRef.current === token) {
        setResult(outcome);
      }
    } catch {
      // Next.js masks the message of an error thrown by a server action in
      // production, so there is nothing more specific to show here.
      if (requestRef.current === token) {
        setResult({ ok: false, error: "Importing failed. Please try again." });
      }
    } finally {
      if (requestRef.current === token) {
        setImporting(false);
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import OPML</DialogTitle>
          <DialogDescription>
            Subscribe to every feed in an OPML file exported from another
            reader. Feeds you already have are left as they are.
          </DialogDescription>
        </DialogHeader>

        {result?.ok ? (
          <div className="flex flex-col gap-4">
            <p className="text-sm">{summarize(result)}</p>
            <SkippedFeeds
              heading="This server doesn't allow fetching from:"
              titles={result.refused}
            />
            <SkippedFeeds
              heading="Could not import:"
              titles={result.unusable}
            />
            <div className="flex flex-row justify-end">
              <DialogClose render={<Button className="w-24 cursor-pointer" />}>
                Close
              </DialogClose>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="opml-file">OPML file</Label>
              <Input
                id="opml-file"
                type="file"
                accept={ACCEPTED_TYPES}
                disabled={importing}
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
            </div>

            {result && !result.ok && (
              <Alert variant="destructive">
                <AlertDescription>{result.error}</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-row justify-end gap-2">
              <DialogClose
                render={
                  <Button
                    className="w-24 cursor-pointer"
                    type="button"
                    variant="secondary"
                  />
                }
              >
                Cancel
              </DialogClose>
              <Button
                className="w-24 cursor-pointer"
                disabled={importing || !file}
                type="submit"
              >
                {importing ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  "Import"
                )}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default ImportOpmlDialog;
