export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

type ProjectBill = {
  estimate_bill_id: string | null
  id: string
  project_id: string
  vendor: string
  bill_number: string
  amount: number
  paid_amount: number
  balance: number
}

type ProjectPayment = {
  bill_splits: Record<string, number>
  coi_release_reason: string | null
  refund_of: string | null
  applied_amount: number | null
  retainer_id: string | null
  id: string
  project_id: string
  bill_id: string | null
  receivable_id: string | null
  receipt_source: "Client" | "Lender" | "Self-funded" | "Other" | null
  funding_draw_id: string | null
  submitted_by: string | null
  approved_by: string | null
  approval_status: "posted" | "pending"
  direction: "received" | "paid_out"
  payment_date: string
  method: "Check" | "Wire" | "ACH" | "Cash" | "Card" | "Other"
  reference: string | null
  check_number: string | null
  amount: number
  attachment_path: string | null
  void_reason: string | null
  updated_at: string
}

type ProjectPaymentAudit = {
  id: string
  project_id: string
  payment_id: string
  actor_id: string
  action: "created" | "edited" | "voided" | "approved"
  before_data: Json | null
  after_data: Json
  created_at: string
}

type ProjectPaymentDetails = Pick<ProjectPayment,
  "bill_id" | "payment_date" | "method" | "reference" | "check_number" | "amount" | "attachment_path"
>

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      project_retainers: {
        Row: { id: string; project_id: string; label: string; amount: number; created_at: string; sent_at: string | null }
        Insert: { project_id: string; label: string; amount: number }
        Update: { sent_at: string }
        Relationships: []
      }
      payment_accounting_preferences: {
        Row: { user_id: string; received_account: string; paid_out_account: string; class_name: string | null; cost_code: string | null }
        Insert: { user_id: string; received_account: string; paid_out_account: string; class_name: string | null; cost_code: string | null }
        Update: never
        Relationships: []
      }
      payment_accounting_exports: {
        Row: { payment_id: string; project_id: string; exported_at: string; exported_by: string }
        Insert: never
        Update: never
        Relationships: []
      }
      project_bills: {
        Row: ProjectBill
        Insert: Pick<ProjectBill, "project_id" | "vendor" | "bill_number" | "amount">
        Update: never
        Relationships: []
      }
      project_payment_settings: {
        Row: { project_id: string; payout_approval_limit: number | null }
        Insert: { project_id: string; payout_approval_limit: number | null }
        Update: { payout_approval_limit?: number | null }
        Relationships: []
      }
      project_receivables: {
        Row: {
          id: string
          project_id: string
          kind: "Invoice" | "Milestone"
          label: string
          due_date: string | null
          amount: number
          paid_amount: number
          balance: number
        }
        Insert: {
          project_id: string
          kind: "Invoice" | "Milestone"
          label: string
          due_date: string | null
          amount: number
        }
        Update: never
        Relationships: []
      }
      project_payments: {
        Row: ProjectPayment
        Insert: ProjectPaymentDetails & Pick<ProjectPayment, "id" | "project_id" | "direction"> & Partial<Pick<ProjectPayment, "receipt_source" | "receivable_id" | "bill_splits" | "coi_release_reason" | "applied_amount" | "refund_of" | "retainer_id">>
        Update: Partial<ProjectPaymentDetails & Pick<ProjectPayment, "void_reason" | "receipt_source" | "receivable_id" | "bill_splits" | "coi_release_reason" | "applied_amount">>
        Relationships: []
      }
      project_payment_audit: {
        Row: ProjectPaymentAudit
        Insert: never
        Update: never
        Relationships: []
      }
      account_subscriptions: {
        Row: {
          autopay_enabled: boolean
          billing_cycle: string
          cancel_at_period_end: boolean
          cancel_reason: string | null
          canceled_at: string | null
          company_id: string | null
          created_at: string
          current_period_end: string
          current_period_start: string
          discount_label: string | null
          discount_months: number | null
          discount_pct: number | null
          discount_started_on: string | null
          id: string
          owner_id: string
          past_due_since: string | null
          paused_until: string | null
          pending_billing_cycle: string | null
          pending_effective_on: string | null
          pending_plan_id: string | null
          plan_id: string
          seats: number
          started_at: string
          status: string
          suspended_at: string | null
          updated_at: string
        }
        Insert: {
          autopay_enabled?: boolean
          billing_cycle?: string
          cancel_at_period_end?: boolean
          cancel_reason?: string | null
          canceled_at?: string | null
          company_id?: string | null
          created_at?: string
          current_period_end?: string
          current_period_start?: string
          discount_label?: string | null
          discount_months?: number | null
          discount_pct?: number | null
          discount_started_on?: string | null
          id?: string
          owner_id: string
          past_due_since?: string | null
          paused_until?: string | null
          pending_billing_cycle?: string | null
          pending_effective_on?: string | null
          pending_plan_id?: string | null
          plan_id?: string
          seats?: number
          started_at?: string
          status?: string
          suspended_at?: string | null
          updated_at?: string
        }
        Update: {
          autopay_enabled?: boolean
          billing_cycle?: string
          cancel_at_period_end?: boolean
          cancel_reason?: string | null
          canceled_at?: string | null
          company_id?: string | null
          created_at?: string
          current_period_end?: string
          current_period_start?: string
          discount_label?: string | null
          discount_months?: number | null
          discount_pct?: number | null
          discount_started_on?: string | null
          id?: string
          owner_id?: string
          past_due_since?: string | null
          paused_until?: string | null
          pending_billing_cycle?: string | null
          pending_effective_on?: string | null
          pending_plan_id?: string | null
          plan_id?: string
          seats?: number
          started_at?: string
          status?: string
          suspended_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_subscriptions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_disputes: {
        Row: {
          amount: number
          attachments: Json
          charge_label: string
          charged_on: string | null
          created_at: string
          desired_outcome: string | null
          details: string
          id: string
          invoice_id: string | null
          order_id: string | null
          owner_id: string
          reason: string
          resolution: string | null
          resolved_at: string | null
          response_due_at: string
          status: string
          updated_at: string
        }
        Insert: {
          amount?: number
          attachments?: Json
          charge_label: string
          charged_on?: string | null
          created_at?: string
          desired_outcome?: string | null
          details: string
          id?: string
          invoice_id?: string | null
          order_id?: string | null
          owner_id: string
          reason: string
          resolution?: string | null
          resolved_at?: string | null
          response_due_at?: string
          status?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          attachments?: Json
          charge_label?: string
          charged_on?: string | null
          created_at?: string
          desired_outcome?: string | null
          details?: string
          id?: string
          invoice_id?: string | null
          order_id?: string | null
          owner_id?: string
          reason?: string
          resolution?: string | null
          resolved_at?: string | null
          response_due_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_disputes_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "subscription_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_disputes_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          owner_id: string
          role: string
          thread_id: string
        }
        Insert: {
          content: string
          created_at?: string
          id?: string
          owner_id: string
          role: string
          thread_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          owner_id?: string
          role?: string
          thread_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "chat_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_threads: {
        Row: {
          created_at: string
          id: string
          owner_id: string
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          owner_id: string
          title?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          owner_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      companies: {
        Row: {
          vendor_assignment_policy: string
          address: string | null
          address_line2: string | null
          bid_limit: number | null
          city: string | null
          created_at: string
          dba_name: string | null
          documents_logo_url: string | null
          email: string | null
          entity_type: string | null
          id: string
          legal_name: string | null
          license_expires_on: string | null
          license_number: string | null
          license_state: string | null
          logo_url: string | null
          name: string
          owner_id: string
          phone: string | null
          postal_code: string | null
          state: string | null
          tax_id: string | null
          trade_focus: string | null
          updated_at: string
          website: string | null
          work_days: number[]
          year_founded: number | null
        }
        Insert: {
          vendor_assignment_policy?: string
          address?: string | null
          address_line2?: string | null
          bid_limit?: number | null
          city?: string | null
          created_at?: string
          dba_name?: string | null
          documents_logo_url?: string | null
          email?: string | null
          entity_type?: string | null
          id?: string
          legal_name?: string | null
          license_expires_on?: string | null
          license_number?: string | null
          license_state?: string | null
          logo_url?: string | null
          name?: string
          owner_id: string
          phone?: string | null
          postal_code?: string | null
          state?: string | null
          tax_id?: string | null
          trade_focus?: string | null
          updated_at?: string
          website?: string | null
          work_days?: number[]
          year_founded?: number | null
        }
        Update: {
          vendor_assignment_policy?: string
          address?: string | null
          address_line2?: string | null
          bid_limit?: number | null
          city?: string | null
          created_at?: string
          dba_name?: string | null
          documents_logo_url?: string | null
          email?: string | null
          entity_type?: string | null
          id?: string
          legal_name?: string | null
          license_expires_on?: string | null
          license_number?: string | null
          license_state?: string | null
          logo_url?: string | null
          name?: string
          owner_id?: string
          phone?: string | null
          postal_code?: string | null
          state?: string | null
          tax_id?: string | null
          trade_focus?: string | null
          updated_at?: string
          website?: string | null
          work_days?: number[]
          year_founded?: number | null
        }
        Relationships: []
      }
      company_compliance_items: {
        Row: {
          annual_premium: number | null
          carrier?: string | null
          company_id: string
          coverage_amount: string | null
          coverage_limit?: number | null
          created_at: string
          effective_date: string | null
          effective_on?: string | null
          expires_on: string | null
          file_name: string | null
          file_size: number | null
          id: string
          identifier: string | null
          is_verified: boolean
          issuer: string | null
          kind: string
          label?: string | null
          notes: string | null
          owner_id?: string | null
          policy_number?: string | null
          review?: Json | null
          reviewed_at: string | null
          state: string | null
          storage_path: string | null
          title: string
          updated_at: string
          verified_at: string | null
        }
        Insert: {
          annual_premium?: number | null
          carrier?: string | null
          company_id: string
          coverage_amount?: string | null
          coverage_limit?: number | null
          created_at?: string
          effective_date?: string | null
          effective_on?: string | null
          expires_on?: string | null
          file_name?: string | null
          file_size?: number | null
          id?: string
          identifier?: string | null
          is_verified?: boolean
          issuer?: string | null
          kind?: string
          label?: string | null
          notes?: string | null
          owner_id?: string | null
          policy_number?: string | null
          review?: Json | null
          reviewed_at?: string | null
          state?: string | null
          storage_path?: string | null
          title?: string
          updated_at?: string
          verified_at?: string | null
        }
        Update: {
          annual_premium?: number | null
          carrier?: string | null
          company_id?: string
          coverage_amount?: string | null
          coverage_limit?: number | null
          created_at?: string
          effective_date?: string | null
          effective_on?: string | null
          expires_on?: string | null
          file_name?: string | null
          file_size?: number | null
          id?: string
          identifier?: string | null
          is_verified?: boolean
          issuer?: string | null
          kind?: string
          label?: string | null
          notes?: string | null
          owner_id?: string | null
          policy_number?: string | null
          review?: Json | null
          reviewed_at?: string | null
          state?: string | null
          storage_path?: string | null
          title?: string
          updated_at?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_compliance_items_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      company_contacts: {
        Row: {
          access_user_ids: string[] | null
          city: string | null
          company_id: string | null
          company_name: string | null
          contact_type: string
          created_at: string
          deal_id: string | null
          email: string | null
          id: string
          name: string
          notes: string | null
          owner_id: string
          phone: string | null
          state: string | null
          updated_at: string
        }
        Insert: {
          access_user_ids?: string[] | null
          city?: string | null
          company_id?: string | null
          company_name?: string | null
          contact_type?: string
          created_at?: string
          deal_id?: string | null
          email?: string | null
          id?: string
          name: string
          notes?: string | null
          owner_id?: string
          phone?: string | null
          state?: string | null
          updated_at?: string
        }
        Update: {
          access_user_ids?: string[] | null
          city?: string | null
          company_id?: string | null
          company_name?: string | null
          contact_type?: string
          created_at?: string
          deal_id?: string | null
          email?: string | null
          id?: string
          name?: string
          notes?: string | null
          owner_id?: string
          phone?: string | null
          state?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_contacts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_contacts_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
        ]
      }
      company_members: {
        Row: {
          company_id: string
          created_at: string
          display_name: string | null
          email: string
          id: string
          invited_at: string
          invited_by: string | null
          joined_at: string | null
          permissions: Json
          role: Database["public"]["Enums"]["company_role"]
          status: Database["public"]["Enums"]["member_status"]
          updated_at: string
          user_id: string | null
        }
        Insert: {
          company_id: string
          created_at?: string
          display_name?: string | null
          email: string
          id?: string
          invited_at?: string
          invited_by?: string | null
          joined_at?: string | null
          permissions?: Json
          role?: Database["public"]["Enums"]["company_role"]
          status?: Database["public"]["Enums"]["member_status"]
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          company_id?: string
          created_at?: string
          display_name?: string | null
          email?: string
          id?: string
          invited_at?: string
          invited_by?: string | null
          joined_at?: string | null
          permissions?: Json
          role?: Database["public"]["Enums"]["company_role"]
          status?: Database["public"]["Enums"]["member_status"]
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_members_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      company_vendors: {
        Row: {
          address: string | null
          category: string | null
          city: string | null
          company_id: string | null
          contact_name: string | null
          created_at: string
          deposit_pct: number | null
          email: string | null
          id: string
          is_active: boolean
          license_number: string | null
          name: string
          net_days: number | null
          notes: string | null
          owner_id: string
          payment_terms: string | null
          phone: string | null
          state: string | null
          updated_at: string
          website: string | null
        }
        Insert: {
          address?: string | null
          category?: string | null
          city?: string | null
          company_id?: string | null
          contact_name?: string | null
          created_at?: string
          deposit_pct?: number | null
          email?: string | null
          id?: string
          is_active?: boolean
          license_number?: string | null
          name: string
          net_days?: number | null
          notes?: string | null
          owner_id?: string
          payment_terms?: string | null
          phone?: string | null
          state?: string | null
          updated_at?: string
          website?: string | null
        }
        Update: {
          address?: string | null
          category?: string | null
          city?: string | null
          company_id?: string | null
          contact_name?: string | null
          created_at?: string
          deposit_pct?: number | null
          email?: string | null
          id?: string
          is_active?: boolean
          license_number?: string | null
          name?: string
          net_days?: number | null
          notes?: string | null
          owner_id?: string
          payment_terms?: string | null
          phone?: string | null
          state?: string | null
          updated_at?: string
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_vendors_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      company_workday_exceptions: {
        Row: {
          company_id: string
          created_at: string
          end_date?: string | null
          exception_date: string
          id: string
          is_observed?: boolean
          kind: string
          label: string
          notes?: string | null
          owner_id?: string | null
          source: string
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          end_date?: string | null
          exception_date: string
          id?: string
          is_observed?: boolean
          kind: string
          label: string
          notes?: string | null
          owner_id?: string | null
          source?: string
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          end_date?: string | null
          exception_date?: string
          id?: string
          is_observed?: boolean
          kind?: string
          label?: string
          notes?: string | null
          owner_id?: string | null
          source?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_workday_exceptions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_log_files: {
        Row: {
          created_at: string
          file_name: string
          id: string
          log_id: string
          mime_type: string | null
          owner_id: string
          size_bytes: number | null
          storage_path: string
        }
        Insert: {
          created_at?: string
          file_name: string
          id?: string
          log_id: string
          mime_type?: string | null
          owner_id: string
          size_bytes?: number | null
          storage_path: string
        }
        Update: {
          created_at?: string
          file_name?: string
          id?: string
          log_id?: string
          mime_type?: string | null
          owner_id?: string
          size_bytes?: number | null
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_log_files_log_id_fkey"
            columns: ["log_id"]
            isOneToOne: false
            referencedRelation: "daily_logs"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_logs: {
        Row: {
          author_name: string | null
          created_at: string
          deal_id: string | null
          id: string
          log_date: string
          notes: string
          owner_id: string
          project_id: string | null
          status: string
          structured: Json
          updated_at: string
        }
        Insert: {
          author_name?: string | null
          created_at?: string
          deal_id?: string | null
          id?: string
          log_date?: string
          notes?: string
          owner_id: string
          project_id?: string | null
          status?: string
          structured?: Json
          updated_at?: string
        }
        Update: {
          author_name?: string | null
          created_at?: string
          deal_id?: string | null
          id?: string
          log_date?: string
          notes?: string
          owner_id?: string
          project_id?: string | null
          status?: string
          structured?: Json
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_logs_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_logs_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      deal_acquisition: {
        Row: {
          actual_close_date: string | null
          ai_extracted_at: string | null
          ai_extraction: Json | null
          buyer_agent: string | null
          commission_fees: number | null
          contract_date: string | null
          contract_file_name: string | null
          contract_storage_path: string | null
          created_at: string
          deal_id: string
          feasibility_period_days: number | null
          feasibility_tests: Json
          id: string
          lender_contact: string | null
          lender_name: string | null
          listing_agent: string | null
          notes: string | null
          other_acquisition_costs: number | null
          owner_id: string
          purchase_price: number | null
          settlement_allocations: Json
          settlement_doc_type: string | null
          settlement_extracted_at: string | null
          settlement_extraction: Json | null
          settlement_file_name: string | null
          settlement_storage_path: string | null
          status: string | null
          tentative_close_date: string | null
          title_company: string | null
          title_company_contact: string | null
          updated_at: string
        }
        Insert: {
          actual_close_date?: string | null
          ai_extracted_at?: string | null
          ai_extraction?: Json | null
          buyer_agent?: string | null
          commission_fees?: number | null
          contract_date?: string | null
          contract_file_name?: string | null
          contract_storage_path?: string | null
          created_at?: string
          deal_id: string
          feasibility_period_days?: number | null
          feasibility_tests?: Json
          id?: string
          lender_contact?: string | null
          lender_name?: string | null
          listing_agent?: string | null
          notes?: string | null
          other_acquisition_costs?: number | null
          owner_id: string
          purchase_price?: number | null
          settlement_allocations?: Json
          settlement_doc_type?: string | null
          settlement_extracted_at?: string | null
          settlement_extraction?: Json | null
          settlement_file_name?: string | null
          settlement_storage_path?: string | null
          status?: string | null
          tentative_close_date?: string | null
          title_company?: string | null
          title_company_contact?: string | null
          updated_at?: string
        }
        Update: {
          actual_close_date?: string | null
          ai_extracted_at?: string | null
          ai_extraction?: Json | null
          buyer_agent?: string | null
          commission_fees?: number | null
          contract_date?: string | null
          contract_file_name?: string | null
          contract_storage_path?: string | null
          created_at?: string
          deal_id?: string
          feasibility_period_days?: number | null
          feasibility_tests?: Json
          id?: string
          lender_contact?: string | null
          lender_name?: string | null
          listing_agent?: string | null
          notes?: string | null
          other_acquisition_costs?: number | null
          owner_id?: string
          purchase_price?: number | null
          settlement_allocations?: Json
          settlement_doc_type?: string | null
          settlement_extracted_at?: string | null
          settlement_extraction?: Json | null
          settlement_file_name?: string | null
          settlement_storage_path?: string | null
          status?: string | null
          tentative_close_date?: string | null
          title_company?: string | null
          title_company_contact?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "deal_acquisition_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: true
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
        ]
      }
      deal_checklist_items: {
        Row: {
          assignee: string | null
          created_at: string
          deal_id: string
          done: boolean
          due_date: string | null
          id: string
          owner_id: string
          position: number
          stage: number
          title: string
          updated_at: string
        }
        Insert: {
          assignee?: string | null
          created_at?: string
          deal_id: string
          done?: boolean
          due_date?: string | null
          id?: string
          owner_id: string
          position?: number
          stage: number
          title: string
          updated_at?: string
        }
        Update: {
          assignee?: string | null
          created_at?: string
          deal_id?: string
          done?: boolean
          due_date?: string | null
          id?: string
          owner_id?: string
          position?: number
          stage?: number
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "deal_checklist_items_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
        ]
      }
      deal_deletions: {
        Row: {
          address: string | null
          arv_estimate: number | null
          city: string | null
          deal_created_at: string | null
          deal_id: string
          decision: string | null
          deleted_at: string
          deleted_by: string
          id: string
          owner_id: string
          reason_category: string
          reason_note: string | null
          state: string | null
          status: string | null
          strategy: string | null
          zoning_code: string | null
        }
        Insert: {
          address?: string | null
          arv_estimate?: number | null
          city?: string | null
          deal_created_at?: string | null
          deal_id: string
          decision?: string | null
          deleted_at?: string
          deleted_by: string
          id?: string
          owner_id: string
          reason_category: string
          reason_note?: string | null
          state?: string | null
          status?: string | null
          strategy?: string | null
          zoning_code?: string | null
        }
        Update: {
          address?: string | null
          arv_estimate?: number | null
          city?: string | null
          deal_created_at?: string | null
          deal_id?: string
          decision?: string | null
          deleted_at?: string
          deleted_by?: string
          id?: string
          owner_id?: string
          reason_category?: string
          reason_note?: string | null
          state?: string | null
          status?: string | null
          strategy?: string | null
          zoning_code?: string | null
        }
        Relationships: []
      }
      deal_documents: {
        Row: {
          created_at: string
          deal_id: string
          id: string
          kind: string
          mime_type: string | null
          name: string
          owner_id: string
          parent_id: string | null
          size_bytes: number | null
          storage_path: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          deal_id: string
          id?: string
          kind?: string
          mime_type?: string | null
          name: string
          owner_id: string
          parent_id?: string | null
          size_bytes?: number | null
          storage_path?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          deal_id?: string
          id?: string
          kind?: string
          mime_type?: string | null
          name?: string
          owner_id?: string
          parent_id?: string | null
          size_bytes?: number | null
          storage_path?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "deal_documents_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_documents_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "deal_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      deal_pipeline_stages: {
        Row: {
          company_id: string | null
          created_at: string
          id: string
          is_default: boolean
          name: string
          owner_id: string
          position: number
          updated_at: string
        }
        Insert: {
          company_id?: string | null
          created_at?: string
          id?: string
          is_default?: boolean
          name: string
          owner_id: string
          position?: number
          updated_at?: string
        }
        Update: {
          company_id?: string | null
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          owner_id?: string
          position?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "deal_pipeline_stages_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      deals: {
        Row: {
          customer_id: string | null
          address: string
          apn: string | null
          arv_assumptions: Json | null
          arv_basis: string | null
          arv_estimate: number | null
          arv_status: string | null
          city: string | null
          converted_to_project: boolean | null
          created_at: string
          decision: string | null
          dev_memo: Json | null
          documents: Json
          feasibility_data: Json
          id: string
          lifecycle: string
          lot_size_sf: number | null
          max_buildable_sf: number | null
          max_depth_ft: number | null
          max_height_ft: number | null
          max_width_ft: number | null
          owner_id: string
          permit_ai_result: Json | null
          pitch_deck: Json | null
          proforma_confirmed: boolean
          project_id: string | null
          risk_flags: Json
          setbacks_front: number | null
          setbacks_rear: number | null
          setbacks_side: number | null
          state: string | null
          status: string
          strategy: string | null
          strategy_options: Json
          subject_program: Json | null
          updated_at: string
          zoning_code: string | null
          zoning_summary: string | null
        }
        Insert: {
          customer_id?: string | null
          address: string
          apn?: string | null
          arv_assumptions?: Json | null
          arv_basis?: string | null
          arv_estimate?: number | null
          arv_status?: string | null
          city?: string | null
          converted_to_project?: boolean | null
          created_at?: string
          decision?: string | null
          dev_memo?: Json | null
          documents?: Json
          feasibility_data?: Json
          id?: string
          lifecycle?: string
          lot_size_sf?: number | null
          max_buildable_sf?: number | null
          max_depth_ft?: number | null
          max_height_ft?: number | null
          max_width_ft?: number | null
          owner_id: string
          permit_ai_result?: Json | null
          pitch_deck?: Json | null
          proforma_confirmed?: boolean
          project_id?: string | null
          risk_flags?: Json
          setbacks_front?: number | null
          setbacks_rear?: number | null
          setbacks_side?: number | null
          state?: string | null
          status?: string
          strategy?: string | null
          strategy_options?: Json
          subject_program?: Json | null
          updated_at?: string
          zoning_code?: string | null
          zoning_summary?: string | null
        }
        Update: {
          customer_id?: string | null
          address?: string
          apn?: string | null
          arv_assumptions?: Json | null
          arv_basis?: string | null
          arv_estimate?: number | null
          arv_status?: string | null
          city?: string | null
          converted_to_project?: boolean | null
          created_at?: string
          decision?: string | null
          dev_memo?: Json | null
          documents?: Json
          feasibility_data?: Json
          id?: string
          lifecycle?: string
          lot_size_sf?: number | null
          max_buildable_sf?: number | null
          max_depth_ft?: number | null
          max_height_ft?: number | null
          max_width_ft?: number | null
          owner_id?: string
          permit_ai_result?: Json | null
          pitch_deck?: Json | null
          proforma_confirmed?: boolean
          project_id?: string | null
          risk_flags?: Json
          setbacks_front?: number | null
          setbacks_rear?: number | null
          setbacks_side?: number | null
          state?: string | null
          status?: string
          strategy?: string | null
          strategy_options?: Json
          subject_program?: Json | null
          updated_at?: string
          zoning_code?: string | null
          zoning_summary?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deals_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      estimate_files: {
        Row: {
          category: string | null
          created_at: string
          estimate_id: string
          file_name: string
          id: string
          mime_type: string | null
          owner_id: string
          size_bytes: number | null
          storage_path: string
        }
        Insert: {
          category?: string | null
          created_at?: string
          estimate_id: string
          file_name: string
          id?: string
          mime_type?: string | null
          owner_id: string
          size_bytes?: number | null
          storage_path: string
        }
        Update: {
          category?: string | null
          created_at?: string
          estimate_id?: string
          file_name?: string
          id?: string
          mime_type?: string | null
          owner_id?: string
          size_bytes?: number | null
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "estimate_files_estimate_id_fkey"
            columns: ["estimate_id"]
            isOneToOne: false
            referencedRelation: "estimates"
            referencedColumns: ["id"]
          },
        ]
      }
      estimate_item_bills: {
        Row: {
          amount: number
          bill_date: string
          due_date: string | null
          payment_terms: string | null
          net_days: number | null
          deposit_pct: number | null
          retainage_pct: number | null
          paid_amount: number | null
          created_at: string
          document_file_name: string | null
          document_mime_type: string | null
          document_size_bytes: number | null
          document_storage_path: string | null
          estimate_id: string
          id: string
          item_id: string
          notes: string | null
          owner_id: string
          reference: string | null
          status: string
          updated_at: string
          vendor_id: string | null
          vendor_name: string | null
        }
        Insert: {
          amount?: number
          bill_date?: string
          due_date?: string | null
          payment_terms?: string | null
          net_days?: number | null
          deposit_pct?: number | null
          retainage_pct?: number | null
          paid_amount?: number | null
          created_at?: string
          document_file_name?: string | null
          document_mime_type?: string | null
          document_size_bytes?: number | null
          document_storage_path?: string | null
          estimate_id: string
          id?: string
          item_id: string
          notes?: string | null
          owner_id: string
          reference?: string | null
          status?: string
          updated_at?: string
          vendor_id?: string | null
          vendor_name?: string | null
        }
        Update: {
          amount?: number
          bill_date?: string
          due_date?: string | null
          payment_terms?: string | null
          net_days?: number | null
          deposit_pct?: number | null
          retainage_pct?: number | null
          paid_amount?: number | null
          created_at?: string
          document_file_name?: string | null
          document_mime_type?: string | null
          document_size_bytes?: number | null
          document_storage_path?: string | null
          estimate_id?: string
          id?: string
          item_id?: string
          notes?: string | null
          owner_id?: string
          reference?: string | null
          status?: string
          updated_at?: string
          vendor_id?: string | null
          vendor_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "estimate_item_bills_estimate_id_fkey"
            columns: ["estimate_id"]
            isOneToOne: false
            referencedRelation: "estimates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estimate_item_bills_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "estimate_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estimate_item_bills_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "company_vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      estimate_items: {
        Row: {
          actual_cost: number
          benchmark_basis: string | null
          benchmark_flag: string | null
          category: Database["public"]["Enums"]["estimate_category"] | null
          category_name: string | null
          cost_to_complete: number | null
          created_at: string
          description: string
          details: string | null
          estimate_id: string
          id: string
          is_complete: boolean
          line_type: string | null
          markup_pct: number
          owner_id: string
          quantity: number
          sort_order: number
          unit: string | null
          unit_cost: number
          vendor_id: string | null
        }
        Insert: {
          actual_cost?: number
          benchmark_basis?: string | null
          benchmark_flag?: string | null
          category?: Database["public"]["Enums"]["estimate_category"] | null
          category_name?: string | null
          cost_to_complete?: number | null
          created_at?: string
          description: string
          details?: string | null
          estimate_id: string
          id?: string
          is_complete?: boolean
          line_type?: string | null
          markup_pct?: number
          owner_id: string
          quantity?: number
          sort_order?: number
          unit?: string | null
          unit_cost?: number
          vendor_id?: string | null
        }
        Update: {
          actual_cost?: number
          benchmark_basis?: string | null
          benchmark_flag?: string | null
          category?: Database["public"]["Enums"]["estimate_category"] | null
          category_name?: string | null
          cost_to_complete?: number | null
          created_at?: string
          description?: string
          details?: string | null
          estimate_id?: string
          id?: string
          is_complete?: boolean
          line_type?: string | null
          markup_pct?: number
          owner_id?: string
          quantity?: number
          sort_order?: number
          unit?: string | null
          unit_cost?: number
          vendor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "estimate_items_estimate_id_fkey"
            columns: ["estimate_id"]
            isOneToOne: false
            referencedRelation: "estimates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estimate_items_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "company_vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      estimate_signatures: {
        Row: {
          created_at: string
          decision: string | null
          decision_notes: string | null
          email_sent_at: string | null
          estimate_id: string
          expires_at: string | null
          id: string
          message: string | null
          owner_id: string
          recipient_email: string
          recipient_kind: string
          recipient_name: string
          signature_data_url: string | null
          signed_at: string | null
          signed_ip: string | null
          signed_name: string | null
          status: string
          token: string
          updated_at: string
          viewed_at: string | null
        }
        Insert: {
          created_at?: string
          decision?: string | null
          decision_notes?: string | null
          email_sent_at?: string | null
          estimate_id: string
          expires_at?: string | null
          id?: string
          message?: string | null
          owner_id: string
          recipient_email: string
          recipient_kind: string
          recipient_name: string
          signature_data_url?: string | null
          signed_at?: string | null
          signed_ip?: string | null
          signed_name?: string | null
          status?: string
          token: string
          updated_at?: string
          viewed_at?: string | null
        }
        Update: {
          created_at?: string
          decision?: string | null
          decision_notes?: string | null
          email_sent_at?: string | null
          estimate_id?: string
          expires_at?: string | null
          id?: string
          message?: string | null
          owner_id?: string
          recipient_email?: string
          recipient_kind?: string
          recipient_name?: string
          signature_data_url?: string | null
          signed_at?: string | null
          signed_ip?: string | null
          signed_name?: string | null
          status?: string
          token?: string
          updated_at?: string
          viewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "estimate_signatures_estimate_id_fkey"
            columns: ["estimate_id"]
            isOneToOne: false
            referencedRelation: "estimates"
            referencedColumns: ["id"]
          },
        ]
      }
      estimates: {
        Row: {
          created_at: string
          deal_id: string | null
          draw_schedule: Json | null
          estimate_type: string
          id: string
          margin_pct: number
          name: string
          notes: string | null
          owner_id: string
          params: Json | null
          project_id: string | null
          schedule_notes: string | null
          status: string
          tax_pct: number
          terms_and_conditions: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          deal_id?: string | null
          draw_schedule?: Json | null
          estimate_type?: string
          id?: string
          margin_pct?: number
          name: string
          notes?: string | null
          owner_id: string
          params?: Json | null
          project_id?: string | null
          schedule_notes?: string | null
          status?: string
          tax_pct?: number
          terms_and_conditions?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          deal_id?: string | null
          draw_schedule?: Json | null
          estimate_type?: string
          id?: string
          margin_pct?: number
          name?: string
          notes?: string | null
          owner_id?: string
          params?: Json | null
          project_id?: string | null
          schedule_notes?: string | null
          status?: string
          tax_pct?: number
          terms_and_conditions?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "estimates_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estimates_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      finance_saved_reports: {
        Row: {
          created_at: string
          deal_id: string | null
          id: string
          name: string
          owner_id: string
          params: Json
          scope: string
          template: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          deal_id?: string | null
          id?: string
          name: string
          owner_id?: string
          params?: Json
          scope?: string
          template: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          deal_id?: string | null
          id?: string
          name?: string
          owner_id?: string
          params?: Json
          scope?: string
          template?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "finance_saved_reports_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
        ]
      }
      foreman_briefing_runs: {
        Row: {
          accounts_processed: number
          cron_token: string
          last_run_at: string | null
          last_status: string | null
          lock_key: string
          locked_until: string | null
          paused_at: string | null
          paused_reason: string | null
          updated_at: string
        }
        Insert: {
          accounts_processed?: number
          cron_token?: string
          last_run_at?: string | null
          last_status?: string | null
          lock_key: string
          locked_until?: string | null
          paused_at?: string | null
          paused_reason?: string | null
          updated_at?: string
        }
        Update: {
          accounts_processed?: number
          cron_token?: string
          last_run_at?: string | null
          last_status?: string | null
          lock_key?: string
          locked_until?: string | null
          paused_at?: string | null
          paused_reason?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      foreman_briefings: {
        Row: {
          actions: Json
          alerts: Json
          briefing_date: string
          company_id: string | null
          completed_at: string | null
          created_at: string
          error: string | null
          generated_by: string
          greeting: string | null
          id: string
          model: string | null
          owner_id: string
          stats: Json
          status: string
          summary: string | null
        }
        Insert: {
          actions?: Json
          alerts?: Json
          briefing_date?: string
          company_id?: string | null
          completed_at?: string | null
          created_at?: string
          error?: string | null
          generated_by?: string
          greeting?: string | null
          id?: string
          model?: string | null
          owner_id: string
          stats?: Json
          status?: string
          summary?: string | null
        }
        Update: {
          actions?: Json
          alerts?: Json
          briefing_date?: string
          company_id?: string | null
          completed_at?: string | null
          created_at?: string
          error?: string | null
          generated_by?: string
          greeting?: string | null
          id?: string
          model?: string | null
          owner_id?: string
          stats?: Json
          status?: string
          summary?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "foreman_briefings_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      funding_draws: {
        Row: {
          amount_approved: number | null
          amount_funded: number | null
          amount_requested: number
          created_at: string
          date_expected: string | null
          date_funded: string | null
          date_requested: string | null
          date_submitted: string | null
          funding_notice_reference: string | null
          description: string | null
          draw_number: number
          funding_id: string
          id: string
          loan_id: string | null
          note: string | null
          owner_id: string
          schedule_task_id: string | null
          status: string
          trigger_label: string | null
          updated_at: string
        }
        Insert: {
          amount_approved?: number | null
          amount_funded?: number | null
          amount_requested?: number
          created_at?: string
          date_expected?: string | null
          date_funded?: string | null
          date_requested?: string | null
          date_submitted?: string | null
          funding_notice_reference?: string | null
          description?: string | null
          draw_number?: number
          funding_id: string
          id?: string
          loan_id?: string | null
          note?: string | null
          owner_id?: string
          schedule_task_id?: string | null
          status?: string
          trigger_label?: string | null
          updated_at?: string
        }
        Update: {
          amount_approved?: number | null
          amount_funded?: number | null
          amount_requested?: number
          created_at?: string
          date_expected?: string | null
          date_funded?: string | null
          date_requested?: string | null
          date_submitted?: string | null
          funding_notice_reference?: string | null
          description?: string | null
          draw_number?: number
          funding_id?: string
          id?: string
          loan_id?: string | null
          note?: string | null
          owner_id?: string
          schedule_task_id?: string | null
          status?: string
          trigger_label?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "funding_draws_funding_id_fkey"
            columns: ["funding_id"]
            isOneToOne: false
            referencedRelation: "project_funding"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "funding_draws_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "funding_loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "funding_draws_schedule_task_id_fkey"
            columns: ["schedule_task_id"]
            isOneToOne: false
            referencedRelation: "schedule_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      funding_loans: {
        Row: {
          budget_lines: Json
          budget_total: number
          created_at: string
          days_to_fund: number
          draw_cadence: string | null
          funding_id: string
          holdback_amount: number
          id: string
          label: string
          lender_name: string | null
          owner_id: string
          reimbursement_pct: number
          status: string
          updated_at: string
        }
        Insert: {
          budget_lines?: Json
          budget_total?: number
          created_at?: string
          days_to_fund?: number
          draw_cadence?: string | null
          funding_id: string
          holdback_amount?: number
          id?: string
          label?: string
          lender_name?: string | null
          owner_id?: string
          reimbursement_pct?: number
          status?: string
          updated_at?: string
        }
        Update: {
          budget_lines?: Json
          budget_total?: number
          created_at?: string
          days_to_fund?: number
          draw_cadence?: string | null
          funding_id?: string
          holdback_amount?: number
          id?: string
          label?: string
          lender_name?: string | null
          owner_id?: string
          reimbursement_pct?: number
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "funding_loans_funding_id_fkey"
            columns: ["funding_id"]
            isOneToOne: false
            referencedRelation: "project_funding"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          amount: number
          buildable_sf: number | null
          created_at: string
          deal_id: string | null
          design_choice: string | null
          design_option: string | null
          eta: string
          fulfilled_at: string | null
          fulfillment: string | null
          id: string
          line_items: Json
          notes: string | null
          order_details: Json
          owner_id: string
          pipedrive_synced: boolean
          plan_model_id: string | null
          service_id: string
          status: string
          stripe_session_id: string | null
          total: number
          updated_at: string
          vendor_id: string | null
        }
        Insert: {
          amount?: number
          buildable_sf?: number | null
          created_at?: string
          deal_id?: string | null
          design_choice?: string | null
          design_option?: string | null
          eta?: string
          fulfilled_at?: string | null
          fulfillment?: string | null
          id?: string
          line_items?: Json
          notes?: string | null
          order_details?: Json
          owner_id: string
          pipedrive_synced?: boolean
          plan_model_id?: string | null
          service_id: string
          status?: string
          stripe_session_id?: string | null
          total?: number
          updated_at?: string
          vendor_id?: string | null
        }
        Update: {
          amount?: number
          buildable_sf?: number | null
          created_at?: string
          deal_id?: string | null
          design_choice?: string | null
          design_option?: string | null
          eta?: string
          fulfilled_at?: string | null
          fulfillment?: string | null
          id?: string
          line_items?: Json
          notes?: string | null
          order_details?: Json
          owner_id?: string
          pipedrive_synced?: boolean
          plan_model_id?: string | null
          service_id?: string
          status?: string
          stripe_session_id?: string | null
          total?: number
          updated_at?: string
          vendor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_plan_model_id_fkey"
            columns: ["plan_model_id"]
            isOneToOne: false
            referencedRelation: "plan_models"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      owners_rep_agreements: {
        Row: {
          balance: number
          construction_cost: number
          created_at: string
          deal_id: string | null
          fee: number
          id: string
          initials: Json
          installment_count: number
          minimum_applied: boolean
          mobilization_fee: number
          monthly_installment: number
          onboarding_fee: number
          owner_id: string
          property_address: string | null
          sections: Json
          service_id: string | null
          signature_data_url: string | null
          signed_at: string | null
          signed_initials: string | null
          signed_ip: string | null
          signed_name: string | null
          status: string
          tier: string
          tier_label: string
          tier_pct: number
          updated_at: string
        }
        Insert: {
          balance?: number
          construction_cost?: number
          created_at?: string
          deal_id?: string | null
          fee?: number
          id?: string
          initials?: Json
          installment_count?: number
          minimum_applied?: boolean
          mobilization_fee?: number
          monthly_installment?: number
          onboarding_fee?: number
          owner_id?: string
          property_address?: string | null
          sections?: Json
          service_id?: string | null
          signature_data_url?: string | null
          signed_at?: string | null
          signed_initials?: string | null
          signed_ip?: string | null
          signed_name?: string | null
          status?: string
          tier: string
          tier_label: string
          tier_pct: number
          updated_at?: string
        }
        Update: {
          balance?: number
          construction_cost?: number
          created_at?: string
          deal_id?: string | null
          fee?: number
          id?: string
          initials?: Json
          installment_count?: number
          minimum_applied?: boolean
          mobilization_fee?: number
          monthly_installment?: number
          onboarding_fee?: number
          owner_id?: string
          property_address?: string | null
          sections?: Json
          service_id?: string | null
          signature_data_url?: string | null
          signed_at?: string | null
          signed_initials?: string | null
          signed_ip?: string | null
          signed_name?: string | null
          status?: string
          tier?: string
          tier_label?: string
          tier_pct?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "owners_rep_agreements_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "owners_rep_agreements_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_methods: {
        Row: {
          account_type: string | null
          bank_name: string | null
          billing_address: string | null
          brand: string | null
          created_at: string
          exp_month: number | null
          exp_year: number | null
          holder_name: string
          id: string
          is_default: boolean
          kind: string
          last4: string
          owner_id: string
          provider_ref: string | null
          status: string
          updated_at: string
        }
        Insert: {
          account_type?: string | null
          bank_name?: string | null
          billing_address?: string | null
          brand?: string | null
          created_at?: string
          exp_month?: number | null
          exp_year?: number | null
          holder_name: string
          id?: string
          is_default?: boolean
          kind?: string
          last4: string
          owner_id: string
          provider_ref?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          account_type?: string | null
          bank_name?: string | null
          billing_address?: string | null
          brand?: string | null
          created_at?: string
          exp_month?: number | null
          exp_year?: number | null
          holder_name?: string
          id?: string
          is_default?: boolean
          kind?: string
          last4?: string
          owner_id?: string
          provider_ref?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      plan_models: {
        Row: {
          baths: number
          beds: number
          created_at: string
          description: string | null
          flat_price: number
          id: string
          image_url: string | null
          name: string
          sqft: number
          updated_at: string
        }
        Insert: {
          baths: number
          beds: number
          created_at?: string
          description?: string | null
          flat_price: number
          id?: string
          image_url?: string | null
          name: string
          sqft: number
          updated_at?: string
        }
        Update: {
          baths?: number
          beds?: number
          created_at?: string
          description?: string | null
          flat_price?: number
          id?: string
          image_url?: string | null
          name?: string
          sqft?: number
          updated_at?: string
        }
        Relationships: []
      }
      platform_defaults: {
        Row: {
          contingency_pct: number
          created_at: string
          default_deposit_pct: number
          developer_fee_pct: number
          draw_funding_lag_days: number
          hard_cost_per_sf: number
          material_lead_days: number
          material_split_first: number
          material_split_second: number
          soft_cost_pct: number
          updated_at: string
          user_id: string
          vendor_net_terms_days: number
        }
        Insert: {
          contingency_pct?: number
          created_at?: string
          default_deposit_pct?: number
          developer_fee_pct?: number
          draw_funding_lag_days?: number
          hard_cost_per_sf?: number
          material_lead_days?: number
          material_split_first?: number
          material_split_second?: number
          soft_cost_pct?: number
          updated_at?: string
          user_id: string
          vendor_net_terms_days?: number
        }
        Update: {
          contingency_pct?: number
          created_at?: string
          default_deposit_pct?: number
          developer_fee_pct?: number
          draw_funding_lag_days?: number
          hard_cost_per_sf?: number
          material_lead_days?: number
          material_split_first?: number
          material_split_second?: number
          soft_cost_pct?: number
          updated_at?: string
          user_id?: string
          vendor_net_terms_days?: number
        }
        Relationships: []
      }
      profiles: {
        Row: {
          annual_volume: string | null
          avatar_url: string | null
          company: string | null
          created_at: string
          display_name: string | null
          full_name: string | null
          heard_about: string | null
          id: string
          onboarding_completed: boolean
          phone: string | null
          pipedrive_deal_id: string | null
          pipedrive_person_id: string | null
          pipedrive_synced: boolean
          primary_use_case: string | null
          role: string | null
          role_confirmed: boolean
          updated_at: string
          user_role: string | null
          user_type: string | null
        }
        Insert: {
          annual_volume?: string | null
          avatar_url?: string | null
          company?: string | null
          created_at?: string
          display_name?: string | null
          full_name?: string | null
          heard_about?: string | null
          id: string
          onboarding_completed?: boolean
          phone?: string | null
          pipedrive_deal_id?: string | null
          pipedrive_person_id?: string | null
          pipedrive_synced?: boolean
          primary_use_case?: string | null
          role?: string | null
          role_confirmed?: boolean
          updated_at?: string
          user_role?: string | null
          user_type?: string | null
        }
        Update: {
          annual_volume?: string | null
          avatar_url?: string | null
          company?: string | null
          created_at?: string
          display_name?: string | null
          full_name?: string | null
          heard_about?: string | null
          id?: string
          onboarding_completed?: boolean
          phone?: string | null
          pipedrive_deal_id?: string | null
          pipedrive_person_id?: string | null
          pipedrive_synced?: boolean
          primary_use_case?: string | null
          role?: string | null
          role_confirmed?: boolean
          updated_at?: string
          user_role?: string | null
          user_type?: string | null
        }
        Relationships: []
      }
      project_funding: {
        Row: {
          created_at: string
          days_to_fund: number
          deal_id: string
          id: string
          mode: string
          notes: string | null
          owner_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          days_to_fund?: number
          deal_id: string
          id?: string
          mode?: string
          notes?: string | null
          owner_id?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          days_to_fund?: number
          deal_id?: string
          id?: string
          mode?: string
          notes?: string | null
          owner_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_funding_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: true
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          bathrooms: number | null
          bedrooms: number | null
          budget_allocated: number
          contract_value: number | null
          converted_from_deal: boolean | null
          coordinator: string | null
          created_at: string
          current_phase: string | null
          deal_id: string | null
          description: string | null
          estimate_id: string | null
          finish_level: string | null
          finished_living_sf: number | null
          gross_construction_sf: number | null
          id: string
          name: string
          owner_id: string
          phase: string
          photo_url: string | null
          priority: string
          progress_pct: number
          project_manager: string | null
          property_type: string | null
          schedule_note: string | null
          source_deal_id: string | null
          start_date: string | null
          status: string
          superintendent: string | null
          target_completion: string | null
          team_subs: Json
          updated_at: string
        }
        Insert: {
          bathrooms?: number | null
          bedrooms?: number | null
          budget_allocated?: number
          contract_value?: number | null
          converted_from_deal?: boolean | null
          coordinator?: string | null
          created_at?: string
          current_phase?: string | null
          deal_id?: string | null
          description?: string | null
          estimate_id?: string | null
          finish_level?: string | null
          finished_living_sf?: number | null
          gross_construction_sf?: number | null
          id?: string
          name: string
          owner_id: string
          phase?: string
          photo_url?: string | null
          priority?: string
          progress_pct?: number
          project_manager?: string | null
          property_type?: string | null
          schedule_note?: string | null
          source_deal_id?: string | null
          start_date?: string | null
          status?: string
          superintendent?: string | null
          target_completion?: string | null
          team_subs?: Json
          updated_at?: string
        }
        Update: {
          bathrooms?: number | null
          bedrooms?: number | null
          budget_allocated?: number
          contract_value?: number | null
          converted_from_deal?: boolean | null
          coordinator?: string | null
          created_at?: string
          current_phase?: string | null
          deal_id?: string | null
          description?: string | null
          estimate_id?: string | null
          finish_level?: string | null
          finished_living_sf?: number | null
          gross_construction_sf?: number | null
          id?: string
          name?: string
          owner_id?: string
          phase?: string
          photo_url?: string | null
          priority?: string
          progress_pct?: number
          project_manager?: string | null
          property_type?: string | null
          schedule_note?: string | null
          source_deal_id?: string | null
          start_date?: string | null
          status?: string
          superintendent?: string | null
          target_completion?: string | null
          team_subs?: Json
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_estimate_id_fkey"
            columns: ["estimate_id"]
            isOneToOne: false
            referencedRelation: "estimates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_source_deal_id_fkey"
            columns: ["source_deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
        ]
      }
      schedule_categories: {
        Row: {
          color: string
          company_id: string | null
          created_at: string
          id: string
          name: string
          owner_id: string
          position: number
          schedule_id: string | null
          updated_at: string
        }
        Insert: {
          color?: string
          company_id?: string | null
          created_at?: string
          id?: string
          name: string
          owner_id: string
          position?: number
          schedule_id?: string | null
          updated_at?: string
        }
        Update: {
          color?: string
          company_id?: string | null
          created_at?: string
          id?: string
          name?: string
          owner_id?: string
          position?: number
          schedule_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "schedule_categories_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_categories_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "schedules"
            referencedColumns: ["id"]
          },
        ]
      }
      schedule_task_comments: {
        Row: {
          author_id: string
          author_name: string | null
          body: string
          created_at: string
          id: string
          mentioned_email: string | null
          owner_id: string
          task_id: string
        }
        Insert: {
          author_id: string
          author_name?: string | null
          body: string
          created_at?: string
          id?: string
          mentioned_email?: string | null
          owner_id: string
          task_id: string
        }
        Update: {
          author_id?: string
          author_name?: string | null
          body?: string
          created_at?: string
          id?: string
          mentioned_email?: string | null
          owner_id?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "schedule_task_comments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "schedule_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      schedule_task_files: {
        Row: {
          created_at: string
          file_name: string
          id: string
          mime_type: string | null
          owner_id: string
          size_bytes: number | null
          storage_path: string
          task_id: string
        }
        Insert: {
          created_at?: string
          file_name: string
          id?: string
          mime_type?: string | null
          owner_id: string
          size_bytes?: number | null
          storage_path: string
          task_id: string
        }
        Update: {
          created_at?: string
          file_name?: string
          id?: string
          mime_type?: string | null
          owner_id?: string
          size_bytes?: number | null
          storage_path?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "schedule_task_files_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "schedule_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      schedule_task_links: {
        Row: {
          created_at: string
          id: string
          lag_days: number
          link_type: string
          owner_id: string
          predecessor_id: string
          schedule_id: string
          successor_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          lag_days?: number
          link_type?: string
          owner_id: string
          predecessor_id: string
          schedule_id: string
          successor_id: string
        }
        Update: {
          created_at?: string
          id?: string
          lag_days?: number
          link_type?: string
          owner_id?: string
          predecessor_id?: string
          schedule_id?: string
          successor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "schedule_task_links_predecessor_id_fkey"
            columns: ["predecessor_id"]
            isOneToOne: false
            referencedRelation: "schedule_tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_task_links_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "schedules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_task_links_successor_id_fkey"
            columns: ["successor_id"]
            isOneToOne: false
            referencedRelation: "schedule_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      schedule_tasks: {
        Row: {
          actual_end: string | null
          actual_start: string | null
          amount: number | null
          assignee: string | null
          assignee_kind: string
          assignee_member_id: string | null
          baseline_end: string | null
          baseline_start: string | null
          category_id: string | null
          checklist: Json
          cost_code: string | null
          created_at: string
          depends_on: string | null
          description: string | null
          duration_days: number
          end_confirmed: boolean
          end_date: string
          id: string
          name: string
          owner_id: string
          percent_complete: number
          phase: string
          repeat_rule: string
          schedule_id: string
          sort_order: number
          start_confirmed: boolean
          start_date: string
          status: string
          task_type: Database["public"]["Enums"]["schedule_task_type"]
          updated_at: string
          vendor_id: string | null
        }
        Insert: {
          actual_end?: string | null
          actual_start?: string | null
          amount?: number | null
          assignee?: string | null
          assignee_kind?: string
          assignee_member_id?: string | null
          baseline_end?: string | null
          baseline_start?: string | null
          category_id?: string | null
          checklist?: Json
          cost_code?: string | null
          created_at?: string
          depends_on?: string | null
          description?: string | null
          duration_days?: number
          end_confirmed?: boolean
          end_date: string
          id?: string
          name: string
          owner_id: string
          percent_complete?: number
          phase: string
          repeat_rule?: string
          schedule_id: string
          sort_order?: number
          start_confirmed?: boolean
          start_date: string
          status?: string
          task_type?: Database["public"]["Enums"]["schedule_task_type"]
          updated_at?: string
          vendor_id?: string | null
        }
        Update: {
          actual_end?: string | null
          actual_start?: string | null
          amount?: number | null
          assignee?: string | null
          assignee_kind?: string
          assignee_member_id?: string | null
          baseline_end?: string | null
          baseline_start?: string | null
          category_id?: string | null
          checklist?: Json
          cost_code?: string | null
          created_at?: string
          depends_on?: string | null
          description?: string | null
          duration_days?: number
          end_confirmed?: boolean
          end_date?: string
          id?: string
          name?: string
          owner_id?: string
          percent_complete?: number
          phase?: string
          repeat_rule?: string
          schedule_id?: string
          sort_order?: number
          start_confirmed?: boolean
          start_date?: string
          status?: string
          task_type?: Database["public"]["Enums"]["schedule_task_type"]
          updated_at?: string
          vendor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "schedule_tasks_category_fk"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "schedule_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_tasks_depends_on_fkey"
            columns: ["depends_on"]
            isOneToOne: false
            referencedRelation: "schedule_tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_tasks_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "schedules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_tasks_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "company_vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      schedule_template_tasks: {
        Row: {
          category_name: string
          cost_code: string | null
          created_at: string
          description: string | null
          duration_days: number
          id: string
          name: string
          offset_days: number
          owner_id: string | null
          sort_order: number
          task_type: string
          template_id: string
        }
        Insert: {
          category_name?: string
          cost_code?: string | null
          created_at?: string
          description?: string | null
          duration_days?: number
          id?: string
          name: string
          offset_days?: number
          owner_id?: string | null
          sort_order?: number
          task_type?: string
          template_id: string
        }
        Update: {
          category_name?: string
          cost_code?: string | null
          created_at?: string
          description?: string | null
          duration_days?: number
          id?: string
          name?: string
          offset_days?: number
          owner_id?: string | null
          sort_order?: number
          task_type?: string
          template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "schedule_template_tasks_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "schedule_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      schedule_templates: {
        Row: {
          company_id: string | null
          created_at: string
          description: string | null
          id: string
          is_builtin: boolean
          name: string
          owner_id: string | null
          updated_at: string
        }
        Insert: {
          company_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          is_builtin?: boolean
          name: string
          owner_id?: string | null
          updated_at?: string
        }
        Update: {
          company_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          is_builtin?: boolean
          name?: string
          owner_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "schedule_templates_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      schedules: {
        Row: {
          created_at: string
          deal_id: string | null
          estimate_id: string | null
          id: string
          notes: string | null
          owner_id: string
          project_id: string | null
          schedule_type: Database["public"]["Enums"]["schedule_type"]
          start_date: string
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          deal_id?: string | null
          estimate_id?: string | null
          id?: string
          notes?: string | null
          owner_id: string
          project_id?: string | null
          schedule_type?: Database["public"]["Enums"]["schedule_type"]
          start_date: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          deal_id?: string | null
          estimate_id?: string | null
          id?: string
          notes?: string | null
          owner_id?: string
          project_id?: string | null
          schedule_type?: Database["public"]["Enums"]["schedule_type"]
          start_date?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "schedules_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedules_estimate_id_fkey"
            columns: ["estimate_id"]
            isOneToOne: false
            referencedRelation: "estimates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedules_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      services: {
        Row: {
          base_price: number
          category: string
          created_at: string
          description: string | null
          fulfillment: string
          id: string
          includes_permit_ai: boolean
          is_active: boolean
          is_conditional: boolean
          name: string
          pre_dev_stage: number
          price_unit: string
          type: string
          updated_at: string
        }
        Insert: {
          base_price?: number
          category: string
          created_at?: string
          description?: string | null
          fulfillment: string
          id?: string
          includes_permit_ai?: boolean
          is_active?: boolean
          is_conditional?: boolean
          name: string
          pre_dev_stage: number
          price_unit?: string
          type: string
          updated_at?: string
        }
        Update: {
          base_price?: number
          category?: string
          created_at?: string
          description?: string | null
          fulfillment?: string
          id?: string
          includes_permit_ai?: boolean
          is_active?: boolean
          is_conditional?: boolean
          name?: string
          pre_dev_stage?: number
          price_unit?: string
          type?: string
          updated_at?: string
        }
        Relationships: []
      }
      subscription_events: {
        Row: {
          created_at: string
          from_plan_id: string | null
          id: string
          kind: string
          note: string | null
          offer_accepted: string | null
          owner_id: string
          proration_amount: number | null
          subscription_id: string | null
          to_plan_id: string | null
          via_foreman: boolean
        }
        Insert: {
          created_at?: string
          from_plan_id?: string | null
          id?: string
          kind: string
          note?: string | null
          offer_accepted?: string | null
          owner_id: string
          proration_amount?: number | null
          subscription_id?: string | null
          to_plan_id?: string | null
          via_foreman?: boolean
        }
        Update: {
          created_at?: string
          from_plan_id?: string | null
          id?: string
          kind?: string
          note?: string | null
          offer_accepted?: string | null
          owner_id?: string
          proration_amount?: number | null
          subscription_id?: string | null
          to_plan_id?: string | null
          via_foreman?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "subscription_events_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "account_subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_invoices: {
        Row: {
          created_at: string
          discount: number
          id: string
          invoice_number: string
          issued_on: string
          owner_id: string
          paid_on: string | null
          period_end: string
          period_start: string
          plan_name: string
          status: string
          subscription_id: string | null
          subtotal: number
          total: number
        }
        Insert: {
          created_at?: string
          discount?: number
          id?: string
          invoice_number: string
          issued_on?: string
          owner_id: string
          paid_on?: string | null
          period_end: string
          period_start: string
          plan_name: string
          status?: string
          subscription_id?: string | null
          subtotal?: number
          total?: number
        }
        Update: {
          created_at?: string
          discount?: number
          id?: string
          invoice_number?: string
          issued_on?: string
          owner_id?: string
          paid_on?: string | null
          period_end?: string
          period_start?: string
          plan_name?: string
          status?: string
          subscription_id?: string | null
          subtotal?: number
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "subscription_invoices_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "account_subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          assignee: string | null
          created_at: string
          due_date: string | null
          id: string
          owner_id: string
          project_id: string | null
          status: string
          title: string
          updated_at: string
        }
        Insert: {
          assignee?: string | null
          created_at?: string
          due_date?: string | null
          id?: string
          owner_id: string
          project_id: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          assignee?: string | null
          created_at?: string
          due_date?: string | null
          id?: string
          owner_id?: string
          project_id?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      team_activity_reports: {
        Row: {
          company_id: string
          created_at: string
          highlights: Json
          id: string
          model: string | null
          owner_id: string
          period_end: string
          period_start: string
          stats: Json
          summary: string
        }
        Insert: {
          company_id: string
          created_at?: string
          highlights?: Json
          id?: string
          model?: string | null
          owner_id: string
          period_end: string
          period_start: string
          stats?: Json
          summary: string
        }
        Update: {
          company_id?: string
          created_at?: string
          highlights?: Json
          id?: string
          model?: string | null
          owner_id?: string
          period_end?: string
          period_start?: string
          stats?: Json
          summary?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_activity_reports_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      time_activities: {
        Row: {
          billable: boolean
          company_id: string
          cost_code: string | null
          cost_rate: number
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          markup_pct: number
          name: string
          owner_id: string
          taxable: boolean
          updated_at: string
        }
        Insert: {
          billable?: boolean
          company_id: string
          cost_code?: string | null
          cost_rate?: number
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          markup_pct?: number
          name: string
          owner_id: string
          taxable?: boolean
          updated_at?: string
        }
        Update: {
          billable?: boolean
          company_id?: string
          cost_code?: string | null
          cost_rate?: number
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          markup_pct?: number
          name?: string
          owner_id?: string
          taxable?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "time_activities_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      time_activity_members: {
        Row: {
          activity_id: string
          company_id: string
          cost_rate: number | null
          created_at: string
          display_name: string
          id: string
          markup_pct: number | null
          member_id: string | null
          updated_at: string
          user_id: string | null
        }
        Insert: {
          activity_id: string
          company_id: string
          cost_rate?: number | null
          created_at?: string
          display_name: string
          id?: string
          markup_pct?: number | null
          member_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          activity_id?: string
          company_id?: string
          cost_rate?: number | null
          created_at?: string
          display_name?: string
          id?: string
          markup_pct?: number | null
          member_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "time_activity_members_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "time_activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_activity_members_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_activity_members_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "company_members"
            referencedColumns: ["id"]
          },
        ]
      }
      time_entries: {
        Row: {
          activity_id: string | null
          billable: boolean
          billable_amount: number
          company_id: string
          cost_amount: number
          cost_rate: number
          created_at: string
          deal_id: string | null
          entry_date: string
          hours: number
          id: string
          markup_pct: number
          member_id: string | null
          notes: string | null
          owner_id: string
          person_name: string
          project_id: string | null
          updated_at: string
        }
        Insert: {
          activity_id?: string | null
          billable?: boolean
          billable_amount?: number
          company_id: string
          cost_amount?: number
          cost_rate?: number
          created_at?: string
          deal_id?: string | null
          entry_date?: string
          hours?: number
          id?: string
          markup_pct?: number
          member_id?: string | null
          notes?: string | null
          owner_id: string
          person_name: string
          project_id?: string | null
          updated_at?: string
        }
        Update: {
          activity_id?: string | null
          billable?: boolean
          billable_amount?: number
          company_id?: string
          cost_amount?: number
          cost_rate?: number
          created_at?: string
          deal_id?: string | null
          entry_date?: string
          hours?: number
          id?: string
          markup_pct?: number
          member_id?: string | null
          notes?: string | null
          owner_id?: string
          person_name?: string
          project_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "time_entries_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "time_activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_entries_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_entries_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_entries_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "company_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_entries_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      user_sessions: {
        Row: {
          company_id: string | null
          display_name: string | null
          ended_at: string | null
          id: string
          last_path: string | null
          last_seen_at: string
          page_views: number
          started_at: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          company_id?: string | null
          display_name?: string | null
          ended_at?: string | null
          id?: string
          last_path?: string | null
          last_seen_at?: string
          page_views?: number
          started_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          company_id?: string | null
          display_name?: string | null
          ended_at?: string | null
          id?: string
          last_path?: string | null
          last_seen_at?: string
          page_views?: number
          started_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_sessions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      vendors: {
        Row: {
          blurb: string | null
          category: string
          city: string | null
          created_at: string
          id: string
          is_active: boolean
          name: string
          rating: number | null
          service_area: string | null
          state: string | null
          updated_at: string
        }
        Insert: {
          blurb?: string | null
          category: string
          city?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          rating?: number | null
          service_area?: string | null
          state?: string | null
          updated_at?: string
        }
        Update: {
          blurb?: string | null
          category?: string
          city?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          rating?: number | null
          service_area?: string | null
          state?: string | null
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      duplicate_estimate_as_draft: { Args: { source_estimate_id: string }; Returns: string }
      import_project_estimate_bills: { Args: { project_key: string }; Returns: number }
      record_draw_funding_notice: { Args: { deal_key: string; draw_number_arg: number; document_key_arg: string; paid_amount_arg: number; paid_date_arg: string; reference_arg: string }; Returns: undefined }
      payout_coi_warning: { Args: { project_key: string; bill_keys: string[]; as_of: string }; Returns: boolean }
      vendor_project_balance: { Args: { vendor_key: string }; Returns: number }
      export_project_payments: { Args: { project_key: string; payment_keys: string[] }; Returns: { payment_date: string; direction: string; received: number | null; paid_out: number | null; account: string; class_project: string; cost_code: string | null; reference: string | null }[] }
      approve_project_payout: { Args: { payment_key: string; expected_updated_at: string }; Returns: undefined }
      project_payment_capabilities: { Args: { project_key: string }; Returns: { edit: boolean; approve: boolean; userId: string } }
      cu_project_overviews: { Args: { project_id?: string }; Returns: Json[] }
      cu_workspace_permission: { Args: { resource_owner: string; permission_key: string }; Returns: boolean }
      trigger_foreman_briefing_job: { Args: never; Returns: undefined }
      user_company_ids: { Args: { _user_id: string }; Returns: string[] }
      workspace_user_ids: { Args: { _user_id: string }; Returns: string[] }
    }
    Enums: {
      company_role: "super_admin" | "admin" | "member" | "limited"
      estimate_category: "labor" | "materials" | "equipment"
      member_status: "pending" | "active" | "disabled"
      schedule_task_type:
        | "build"
        | "material_order"
        | "inspection"
        | "milestone"
        | "draw_request"
      schedule_type: "construction" | "predevelopment"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      company_role: ["super_admin", "admin", "member", "limited"],
      estimate_category: ["labor", "materials", "equipment"],
      member_status: ["pending", "active", "disabled"],
      schedule_task_type: [
        "build",
        "material_order",
        "inspection",
        "milestone",
        "draw_request",
      ],
      schedule_type: ["construction", "predevelopment"],
    },
  },
} as const
