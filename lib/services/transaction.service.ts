// lib/services/transaction.service.ts
import { createClient } from "@/lib/supabase/client"

const supabase = createClient()

type TransactionKind = "income" | "expense" | "transfer" | "loan"

function formatAmount(amount: number, currency: string) {
  try { return new Intl.NumberFormat("en-CA", { style: "currency", currency }).format(amount) }
  catch { return `${currency} ${amount.toFixed(2)}` }
}

async function getCategoryDetails(categoryId: string) {
  const { data: leaf } = await supabase.from("categories")
    .select("id,name,parent_id,expense_subtype").eq("id", categoryId).maybeSingle()
  if (!leaf) return { path: "", isShared: false }
  const { data: parent } = leaf.parent_id
    ? await supabase.from("categories").select("name,expense_subtype").eq("id", leaf.parent_id).maybeSingle()
    : { data: null }
  return {
    path: parent?.name ? `${parent.name} › ${leaf.name}` : leaf.name,
    isShared: leaf.expense_subtype === "shared" || parent?.expense_subtype === "shared",
  }
}

async function getAccountNames(fromId?: string, toId?: string) {
  const ids = [fromId, toId].filter(Boolean) as string[]
  if (!ids.length) return { fromName: "", toName: "" }
  const { data } = await supabase.from("accounts").select("id,name").in("id", ids)
  const names = new Map((data ?? []).map((row: { id: string; name: string }) => [row.id, row.name]))
  return { fromName: fromId ? names.get(fromId) ?? "" : "", toName: toId ? names.get(toId) ?? "" : "" }
}

async function notifyTransaction(params: {
  userId: string; kind: TransactionKind; amount: number; currency: string
  description?: string; categoryId: string; fromAccountId?: string; toAccountId?: string; url?: string
}) {
  try {
    const [category, accounts] = await Promise.all([
      getCategoryDetails(params.categoryId), getAccountNames(params.fromAccountId, params.toAccountId),
    ])
    const amount = formatAmount(params.amount, params.currency)
    const description = (params.description ?? "").replace(/\\s*\\|\\s*Shared$/i, "").trim()
    const shared = params.kind === "expense" && category.isShared
    const title = params.kind === "income" ? `💰 Income · +${amount}`
      : params.kind === "expense" ? `${shared ? "👥 Shared expense" : "💸 Expense"} · −${amount}`
      : params.kind === "transfer" ? `🔄 Transfer · ${amount}` : `🤝 Loan · ${amount}`
    const accountLine = params.kind === "transfer" || params.kind === "loan"
      ? [accounts.fromName && `From ${accounts.fromName}`, accounts.toName && `To ${accounts.toName}`].filter(Boolean).join(" → ")
      : ""
    const body = [description, category.path, accountLine].filter(Boolean).join(" · ") || "Transaction details unavailable"

    await fetch("/api/push/send", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: params.userId, title, message: body, url: params.url ?? "/transactions",
        tag: `transaction-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      }),
      signal: AbortSignal.timeout(5000),
    })
  } catch {
    // Push is best-effort and must never block a successfully saved transaction.
  }
}

export async function createIncome(params: {
  to_account_id: string; category_id: string; amount: number; description?: string; occurred_at: string; currency: string
}) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")
  const { error } = await supabase.from("transactions").insert({
    user_id: user.id, account_from_id: null, account_to_id: params.to_account_id,
    category_id: params.category_id, direction: "income", amount: params.amount,
    description: params.description ?? null, occurred_at: params.occurred_at, shared_group_id: null, currency: params.currency,
  })
  if (error) throw error
  await notifyTransaction({ userId: user.id, kind: "income", amount: params.amount, currency: params.currency,
    description: params.description, categoryId: params.category_id, toAccountId: params.to_account_id })
}

export async function createExpense(params: {
  from_account_id: string; category_id: string; amount: number; description?: string; occurred_at: string; currency: string
}) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")
  const { error } = await supabase.from("transactions").insert({
    user_id: user.id, account_from_id: params.from_account_id, account_to_id: null,
    category_id: params.category_id, direction: "expense", amount: params.amount,
    description: params.description ?? null, occurred_at: params.occurred_at, shared_group_id: null, currency: params.currency,
  })
  if (error) throw error
  await notifyTransaction({ userId: user.id, kind: "expense", amount: params.amount, currency: params.currency,
    description: params.description, categoryId: params.category_id, fromAccountId: params.from_account_id })
}

export async function createTransfer(params: {
  from_account: string; to_account: string; category_id: string; amount: number; description?: string; occurred_at: string; currency: string
}) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")
  const { error } = await supabase.rpc("create_transfer", {
    p_from_account: params.from_account, p_to_account: params.to_account, p_amount: params.amount,
    p_category_id: params.category_id, p_description: params.description ?? null, p_date: params.occurred_at,
  })
  if (error) throw error
  await notifyTransaction({ userId: user.id, kind: "transfer", amount: params.amount, currency: params.currency,
    description: params.description, categoryId: params.category_id, fromAccountId: params.from_account, toAccountId: params.to_account })
}

export async function createLoan(params: {
  from_account: string; to_account: string; category_id: string; amount: number; description?: string; occurred_at: string; currency: string
}) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")
  const { error } = await supabase.from("transactions").insert({
    user_id: user.id, account_from_id: params.from_account, account_to_id: params.to_account,
    category_id: params.category_id, direction: "loan", amount: params.amount,
    description: params.description ?? null, occurred_at: params.occurred_at, shared_group_id: null, currency: params.currency,
  })
  if (error) throw error
  await notifyTransaction({ userId: user.id, kind: "loan", amount: params.amount, currency: params.currency,
    description: params.description, categoryId: params.category_id, fromAccountId: params.from_account, toAccountId: params.to_account, url: "/loans" })
}

export async function createSharedExpense(params: {
  from_account_id: string; category_id: string; amount: number; description?: string; occurred_at: string
  shared_group_id: string; splits: { user_id: string; amount: number }[]; currency: string
}) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")
  const { error } = await supabase.rpc("create_shared_expense", {
    p_account_from: params.from_account_id, p_category_id: params.category_id, p_amount: params.amount,
    p_description: params.description ?? null, p_date: params.occurred_at,
    p_shared_group_id: params.shared_group_id, p_split: params.splits,
  })
  if (error) throw error
  await notifyTransaction({ userId: user.id, kind: "expense", amount: params.amount, currency: params.currency,
    description: params.description, categoryId: params.category_id, fromAccountId: params.from_account_id })
}
