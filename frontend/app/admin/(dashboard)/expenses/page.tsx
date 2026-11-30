"use client";

import { useCallback, useEffect, useState } from "react";
import { Wallet, Pencil, Trash2, FolderTree, Paperclip } from "lucide-react";
import type { ExpenseCategoryDto, ExpenseDto, ExpenseListDto } from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { SearchInput } from "@/components/ui/search-input";
import { NativeSelect } from "@/components/ui/select";
import { Label } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { TableSkeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/page-state";
import { Button } from "@/components/ui/button";
import { StatCard } from "@/components/ui/stat-card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { DateField } from "@/components/ui/date-field";
import { useAuth } from "@/state/auth-context";
import { compressImage } from "@/lib/utils/compress-image";
import {
  ExpenseFormDialog,
  type ExpenseFormValues,
} from "@/components/expenses/expense-form-dialog";
import {
  ManageCategoriesDialog,
  categoryOptions,
} from "@/components/expenses/manage-categories-dialog";

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** First day of the current month, as the value a date input wants. */
function startOfThisMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
}

export default function AdminExpensesPage() {
  const [data, setData] = useState<ExpenseListDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<ExpenseCategoryDto[]>([]);
  // Defaults to this month — the window an admin actually asks about, and it keeps the first
  // load off the whole ledger.
  const [from, setFrom] = useState(startOfThisMonth);
  const [to, setTo] = useState("");
  const { showToast } = useToast();
  const { user } = useAuth();
  // Who filed a payment is an accountability question, and a SUPER_ADMIN is the one accountable
  // for the ledger — an ADMIN looking at the same screen is looking at their own team's work and
  // does not need every row labelled with a colleague's name.
  const isSuperAdmin = user?.role === "SUPER_ADMIN";

  const load = useCallback(() => {
    setIsLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    // A parent category brings everything filed under it — the server widens this to its children.
    if (category) params.set("categoryId", category);
    if (from) params.set("from", new Date(`${from}T00:00:00`).toISOString());
    // Inclusive of the end day: a "to" of the 30th must include the 30th's expenses.
    if (to) params.set("to", new Date(`${to}T23:59:59`).toISOString());
    // ponytail: no pagination — 200 rows covers any single month. Add it when a filter can
    // realistically return more.
    params.set("take", "200");

    apiClient
      .get<ExpenseListDto>(`/admin/expenses?${params.toString()}`)
      .then(setData)
      .catch((err) => setError(errorMessage(err, "Failed to load expenses.")))
      .finally(() => setIsLoading(false));
  }, [search, category, from, to]);

  useEffect(() => {
    // Refetching when a filter changes is a one-shot lookup, not a subscription.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const loadCategories = useCallback(() => {
    apiClient
      .get<ExpenseCategoryDto[]>("/admin/expense-categories")
      .then(setCategories)
      // The headings failing to load must not take the ledger down with them; the filter just
      // stays empty and the toast on the next action says why.
      .catch(() => setCategories([]));
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  async function save(values: ExpenseFormValues, id?: string) {
    // The file is uploaded separately, so it must not be posted as part of the JSON body — the
    // server rejects unknown fields outright (forbidNonWhitelisted).
    const { receiptFile, ...fields } = values;
    try {
      const saved = id
        ? await apiClient.patch<ExpenseDto>(`/admin/expenses/${id}`, fields)
        : await apiClient.post<ExpenseDto>("/admin/expenses", fields);

      if (receiptFile) {
        // Deliberately after the expense is saved and reported separately: an S3 hiccup should
        // cost the attachment, not the ledger entry that was just recorded.
        const form = new FormData();
        // Photos are shrunk first; a PDF bill is passed through untouched.
        form.append("file", await compressImage(receiptFile));
        try {
          await apiClient.postForm(`/admin/expenses/${saved.id}/receipt`, form);
        } catch (err) {
          showToast({
            variant: "error",
            title: errorMessage(err, "The expense was saved, but the bill did not upload."),
          });
        }
      }

      showToast({
        variant: "success",
        title: id ? "Expense updated" : "Expense recorded",
      });
      load();
    } catch (err) {
      showToast({
        variant: "error",
        title: errorMessage(err, "Couldn't save the expense."),
      });
    }
  }

  /**
   * The bucket blocks public access, so the file is reached through a short-lived signed URL
   * minted per click rather than a link stored in the page — a URL sitting in the DOM would
   * outlive the admin's own session.
   */
  async function openReceipt(id: string) {
    try {
      const { url } = await apiClient.get<{ url: string }>(`/admin/expenses/${id}/receipt`);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      showToast({ variant: "error", title: errorMessage(err, "Couldn't open that bill.") });
    }
  }

  async function remove(id: string) {
    try {
      await apiClient.delete(`/admin/expenses/${id}`);
      showToast({ variant: "success", title: "Expense deleted" });
      load();
    } catch (err) {
      showToast({
        variant: "error",
        title: errorMessage(err, "Couldn't delete the expense."),
      });
    }
  }

  const topCategory = data?.byCategory[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Expenses</h1>
          <p className="text-sm text-muted-foreground">
            What the company spent: salaries, rent, fuel, packaging and the rest.
          </p>
        </div>
        <div className="flex gap-2">
          <ManageCategoriesDialog
            categories={categories}
            onChanged={() => {
              loadCategories();
              // Totals and the category column are named from these, so the ledger reloads too.
              load();
            }}
            trigger={
              <Button variant="secondary" size="sm">
                <FolderTree className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                Manage categories
              </Button>
            }
          />
          <ExpenseFormDialog
            categories={categories}
            trigger={<Button size="sm">Record expense</Button>}
            onSubmit={(values) => save(values)}
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Total in this view" value={rupees(data?.totalAmount ?? 0)} icon={Wallet} />
        <StatCard label="Expenses recorded" value={data?.total ?? 0} />
        <StatCard
          label="Biggest category"
          value={topCategory ? topCategory.categoryName : "—"}
          caption={topCategory ? rupees(topCategory.amount) : undefined}
        />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="sm:w-64">
          <SearchInput
            placeholder="Search vendor, note or bill no…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search expenses"
          />
        </div>
        <NativeSelect
          className="sm:w-48"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label="Filter by category"
        >
          <option value="">All categories</option>
          {categoryOptions(categories).map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </NativeSelect>
        <div className="space-y-1.5">
          <Label htmlFor="expense-from">From</Label>
          <DateField
            id="expense-from"
            title="Spending from"
            className="sm:w-40"
            value={from}
            max={to || undefined}
            clearable
            onChange={setFrom}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="expense-to">To</Label>
          <DateField
            id="expense-to"
            title="Spending to"
            className="sm:w-40"
            value={to}
            min={from || undefined}
            clearable
            onChange={setTo}
          />
        </div>
      </div>

      {isLoading && <TableSkeleton columns={isSuperAdmin ? 8 : 7} />}

      {!isLoading && error && <ErrorState message={error} onRetry={load} />}

      {!isLoading && !error && data?.items.length === 0 && (
        <EmptyState
          icon={<Wallet className="h-8 w-8" aria-hidden />}
          title="No expenses in this period"
          description="Record one to start tracking where the money goes."
        />
      )}

      {!isLoading && !error && data && data.items.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Paid to</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Method</TableHead>
              <TableHead>Amount</TableHead>
              {isSuperAdmin && <TableHead>Recorded by</TableHead>}
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((expense) => (
              <TableRow key={expense.id}>
                <TableCell>{new Date(expense.expenseDate).toLocaleDateString("en-IN")}</TableCell>
                <TableCell>{expense.categoryName}</TableCell>
                <TableCell>{expense.paidTo}</TableCell>
                <TableCell className="text-muted-foreground">
                  {expense.description ?? "—"}
                  {expense.referenceNo ? ` · ${expense.referenceNo}` : ""}
                </TableCell>
                <TableCell className="text-muted-foreground">{expense.paymentMethod}</TableCell>
                <TableCell className="font-medium">{rupees(expense.amount)}</TableCell>
                {isSuperAdmin && (
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {expense.recordedBy ? (
                      <>
                        {expense.recordedBy.name ?? expense.recordedBy.email}
                        {/* The address underneath when a name exists: two admins can share a
                            first name, and the address is what identifies the account. */}
                        {expense.recordedBy.name && (
                          <span className="block text-[11px]">{expense.recordedBy.email}</span>
                        )}
                      </>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                )}
                <TableCell>
                  <div className="flex gap-1">
                    {expense.hasReceipt && (
                      <Button
                        variant="secondary"
                        size="sm"
                        aria-label="Open the attached bill"
                        title={expense.receiptName ?? "Attached bill"}
                        onClick={() => openReceipt(expense.id)}
                      >
                        <Paperclip className="h-3.5 w-3.5" aria-hidden />
                      </Button>
                    )}
                    <ExpenseFormDialog
                      categories={categories}
                      expense={expense}
                      trigger={
                        <Button variant="secondary" size="sm" aria-label="Edit expense">
                          <Pencil className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                      }
                      onSubmit={(values) => save(values, expense.id)}
                    />
                    <ConfirmDialog
                      title="Delete this expense?"
                      description={`${rupees(expense.amount)} paid to ${expense.paidTo}. This cannot be undone.`}
                      confirmLabel="Delete"
                      variant="danger"
                      onConfirm={() => remove(expense.id)}
                      trigger={
                        <Button variant="secondary" size="sm" aria-label="Delete expense">
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                      }
                    />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
