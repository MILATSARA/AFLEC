export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      admins: {
        Row: {
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          actor: string
          at: string
          entity: string
          entity_id: string
          id: number
          meta: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          action: string
          actor: string
          at?: string
          entity: string
          entity_id: string
          id?: never
          meta?: NonNullable<Json>
        }
        Update: {
          action?: string
          actor?: string
          at?: string
          entity?: string
          entity_id?: string
          id?: never
          meta?: NonNullable<Json>
        }
        Relationships: []
      }
      cart_items: {
        Row: {
          cart_id: string
          qty: number
          service_id: string
        }
        ComputedFields: never
        Insert: {
          cart_id: string
          qty?: number
          service_id: string
        }
        Update: {
          cart_id?: string
          qty?: number
          service_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cart_items_cart_id_fkey"
            columns: ["cart_id"]
            isOneToOne: false
            referencedRelation: "carts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cart_items_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      cart_products: {
        Row: {
          cart_id: string
          product_id: string
        }
        ComputedFields: never
        Insert: {
          cart_id: string
          product_id: string
        }
        Update: {
          cart_id?: string
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cart_products_cart_id_fkey"
            columns: ["cart_id"]
            isOneToOne: false
            referencedRelation: "carts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cart_products_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      carts: {
        Row: {
          created_at: string
          id: string
          ip_hash: string | null
          session_hash: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          ip_hash?: string | null
          session_hash: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          ip_hash?: string | null
          session_hash?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      clients: {
        Row: {
          address: NonNullable<Json>
          country: string | null
          created_at: string
          email: string
          id: string
          name: string
          organisation: string | null
          owner_user_id: string | null
          phone: string | null
          tax_id: string | null
        }
        ComputedFields: never
        Insert: {
          address?: NonNullable<Json>
          country?: string | null
          created_at?: string
          email: string
          id?: string
          name: string
          organisation?: string | null
          owner_user_id?: string | null
          phone?: string | null
          tax_id?: string | null
        }
        Update: {
          address?: NonNullable<Json>
          country?: string | null
          created_at?: string
          email?: string
          id?: string
          name?: string
          organisation?: string | null
          owner_user_id?: string | null
          phone?: string | null
          tax_id?: string | null
        }
        Relationships: []
      }
      contract_lots: {
        Row: {
          contract_id: string
          delivered_at: string | null
          delivery_days: number
          due_at: string | null
          id: string
          label: NonNullable<Json>
          lot_no: number
        }
        ComputedFields: never
        Insert: {
          contract_id: string
          delivered_at?: string | null
          delivery_days: number
          due_at?: string | null
          id?: string
          label: NonNullable<Json>
          lot_no: number
        }
        Update: {
          contract_id?: string
          delivered_at?: string | null
          delivery_days?: number
          due_at?: string | null
          id?: string
          label?: NonNullable<Json>
          lot_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "contract_lots_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
        ]
      }
      contracts: {
        Row: {
          body_snapshot: NonNullable<Json>
          client_id: string
          clock_start_at: string | null
          content_hash: string | null
          created_at: string
          deposit_percent: number
          deposit_received_at: string | null
          id: string
          order_id: string | null
          quote_id: string | null
          signature_hash: string | null
          signed_at: string | null
          signer_ip_hash: string | null
          signer_name: string | null
          status: string
          terms_version: string
        }
        ComputedFields: never
        Insert: {
          body_snapshot: NonNullable<Json>
          client_id: string
          clock_start_at?: string | null
          content_hash?: string | null
          created_at?: string
          deposit_percent?: number
          deposit_received_at?: string | null
          id?: string
          order_id?: string | null
          quote_id?: string | null
          signature_hash?: string | null
          signed_at?: string | null
          signer_ip_hash?: string | null
          signer_name?: string | null
          status?: string
          terms_version: string
        }
        Update: {
          body_snapshot?: NonNullable<Json>
          client_id?: string
          clock_start_at?: string | null
          content_hash?: string | null
          created_at?: string
          deposit_percent?: number
          deposit_received_at?: string | null
          id?: string
          order_id?: string | null
          quote_id?: string | null
          signature_hash?: string | null
          signed_at?: string | null
          signer_ip_hash?: string | null
          signer_name?: string | null
          status?: string
          terms_version?: string
        }
        Relationships: [
          {
            foreignKeyName: "contracts_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: true
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      deliverable_files: {
        Row: {
          id: string
          lot_id: string
          name: string
          size: number
          storage_path: string
          uploaded_at: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          lot_id: string
          name: string
          size: number
          storage_path: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Update: {
          id?: string
          lot_id?: string
          name?: string
          size?: number
          storage_path?: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deliverable_files_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "deliverable_lots"
            referencedColumns: ["id"]
          },
        ]
      }
      deliverable_lots: {
        Row: {
          client_feedback: string | null
          contract_lot_id: string
          correction_requested_at: string | null
          id: string
          lot_no: number
          project_id: string
          revision: number
          status: string
          title: NonNullable<Json>
          validated_at: string | null
        }
        ComputedFields: never
        Insert: {
          client_feedback?: string | null
          contract_lot_id: string
          correction_requested_at?: string | null
          id?: string
          lot_no: number
          project_id: string
          revision?: number
          status?: string
          title: NonNullable<Json>
          validated_at?: string | null
        }
        Update: {
          client_feedback?: string | null
          contract_lot_id?: string
          correction_requested_at?: string | null
          id?: string
          lot_no?: number
          project_id?: string
          revision?: number
          status?: string
          title?: NonNullable<Json>
          validated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deliverable_lots_contract_lot_id_fkey"
            columns: ["contract_lot_id"]
            isOneToOne: true
            referencedRelation: "contract_lots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deliverable_lots_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      doc_counters: {
        Row: {
          kind: string
          last_value: number
          year: number
        }
        ComputedFields: never
        Insert: {
          kind: string
          last_value?: number
          year: number
        }
        Update: {
          kind?: string
          last_value?: number
          year?: number
        }
        Relationships: []
      }
      documents: {
        Row: {
          client_id: string | null
          created_at: string
          entity_id: string
          id: string
          kind: string
          path: string
        }
        ComputedFields: never
        Insert: {
          client_id?: string | null
          created_at?: string
          entity_id: string
          id?: string
          kind: string
          path: string
        }
        Update: {
          client_id?: string | null
          created_at?: string
          entity_id?: string
          id?: string
          kind?: string
          path?: string
        }
        Relationships: [
          {
            foreignKeyName: "documents_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      download_grants: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          last_download_at: string | null
          max_downloads: number
          order_id: string | null
          product_id: string
          renewals: number
          signup_id: string | null
          token_hash: string
          used: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          last_download_at?: string | null
          max_downloads?: number
          order_id?: string | null
          product_id: string
          renewals?: number
          signup_id?: string | null
          token_hash: string
          used?: number
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          last_download_at?: string | null
          max_downloads?: number
          order_id?: string | null
          product_id?: string
          renewals?: number
          signup_id?: string | null
          token_hash?: string
          used?: number
        }
        Relationships: [
          {
            foreignKeyName: "download_grants_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "download_grants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "download_grants_signup_id_fkey"
            columns: ["signup_id"]
            isOneToOne: false
            referencedRelation: "lead_magnet_signups"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_lines: {
        Row: {
          id: string
          invoice_id: string
          label: NonNullable<Json>
          position: number
          qty: number
          unit_price_cents: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          invoice_id: string
          label: NonNullable<Json>
          position?: number
          qty?: number
          unit_price_cents: number
        }
        Update: {
          id?: string
          invoice_id?: string
          label?: NonNullable<Json>
          position?: number
          qty?: number
          unit_price_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "invoice_lines_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          client_id: string
          contract_id: string | null
          created_at: string
          currency: string
          due_date: string | null
          id: string
          issued_at: string
          kind: string
          number: string
          order_id: string | null
          paid_at: string | null
          period_end: string | null
          period_start: string | null
          status: string
          subscription_id: string | null
          total_cents: number
        }
        ComputedFields: never
        Insert: {
          client_id: string
          contract_id?: string | null
          created_at?: string
          currency?: string
          due_date?: string | null
          id?: string
          issued_at?: string
          kind: string
          number?: string
          order_id?: string | null
          paid_at?: string | null
          period_end?: string | null
          period_start?: string | null
          status?: string
          subscription_id?: string | null
          total_cents: number
        }
        Update: {
          client_id?: string
          contract_id?: string | null
          created_at?: string
          currency?: string
          due_date?: string | null
          id?: string
          issued_at?: string
          kind?: string
          number?: string
          order_id?: string | null
          paid_at?: string | null
          period_end?: string | null
          period_start?: string | null
          status?: string
          subscription_id?: string | null
          total_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "invoices_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_magnet_signups: {
        Row: {
          confirmed_at: string | null
          consent: boolean
          consent_at: string
          created_at: string
          email: string
          id: string
          ip_hash: string | null
          locale: string
          product_id: string
          token_hash: string | null
          token_sent_at: string | null
        }
        ComputedFields: never
        Insert: {
          confirmed_at?: string | null
          consent: boolean
          consent_at?: string
          created_at?: string
          email: string
          id?: string
          ip_hash?: string | null
          locale?: string
          product_id: string
          token_hash?: string | null
          token_sent_at?: string | null
        }
        Update: {
          confirmed_at?: string | null
          consent?: boolean
          consent_at?: string
          created_at?: string
          email?: string
          id?: string
          ip_hash?: string | null
          locale?: string
          product_id?: string
          token_hash?: string | null
          token_sent_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lead_magnet_signups_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          consent: boolean
          created_at: string
          email: string
          full_name: string
          id: string
          internal_note: string | null
          ip_hash: string | null
          locale: string
          message: string
          organisation: string | null
          phone: string | null
          sector: string
          service: string
          status: string
        }
        ComputedFields: never
        Insert: {
          consent: boolean
          created_at?: string
          email: string
          full_name: string
          id?: string
          internal_note?: string | null
          ip_hash?: string | null
          locale?: string
          message: string
          organisation?: string | null
          phone?: string | null
          sector?: string
          service?: string
          status?: string
        }
        Update: {
          consent?: boolean
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          internal_note?: string | null
          ip_hash?: string | null
          locale?: string
          message?: string
          organisation?: string | null
          phone?: string | null
          sector?: string
          service?: string
          status?: string
        }
        Relationships: []
      }
      messages: {
        Row: {
          author_id: string | null
          author_kind: string
          body: string
          created_at: string
          id: string
          project_id: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          author_kind: string
          body: string
          created_at?: string
          id?: string
          project_id: string
        }
        Update: {
          author_id?: string | null
          author_kind?: string
          body?: string
          created_at?: string
          id?: string
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      newsletter_campaigns: {
        Row: {
          body: NonNullable<Json>
          id: string
          mode: string
          recipients: number
          sent_at: string
          sent_by: string | null
          subject: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          body: NonNullable<Json>
          id?: string
          mode: string
          recipients?: number
          sent_at?: string
          sent_by?: string | null
          subject: NonNullable<Json>
        }
        Update: {
          body?: NonNullable<Json>
          id?: string
          mode?: string
          recipients?: number
          sent_at?: string
          sent_by?: string | null
          subject?: NonNullable<Json>
        }
        Relationships: []
      }
      newsletter_subscribers: {
        Row: {
          confirmed_at: string | null
          created_at: string
          email: string
          id: string
          ip_hash: string | null
          locale: string
          token_hash: string | null
          token_sent_at: string | null
          unsubscribed_at: string | null
        }
        ComputedFields: never
        Insert: {
          confirmed_at?: string | null
          created_at?: string
          email: string
          id?: string
          ip_hash?: string | null
          locale?: string
          token_hash?: string | null
          token_sent_at?: string | null
          unsubscribed_at?: string | null
        }
        Update: {
          confirmed_at?: string | null
          created_at?: string
          email?: string
          id?: string
          ip_hash?: string | null
          locale?: string
          token_hash?: string | null
          token_sent_at?: string | null
          unsubscribed_at?: string | null
        }
        Relationships: []
      }
      notification_log: {
        Row: {
          created_at: string
          entity_id: string
          id: number
          kind: string
          level: number
          locale: string
          status: string
          subject: string
          to_email: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entity_id: string
          id?: never
          kind: string
          level?: number
          locale?: string
          status: string
          subject: string
          to_email: string
        }
        Update: {
          created_at?: string
          entity_id?: string
          id?: never
          kind?: string
          level?: number
          locale?: string
          status?: string
          subject?: string
          to_email?: string
        }
        Relationships: []
      }
      order_inputs: {
        Row: {
          file_path: string | null
          id: string
          key: string
          order_id: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          file_path?: string | null
          id?: string
          key: string
          order_id: string
          value?: NonNullable<Json>
        }
        Update: {
          file_path?: string | null
          id?: string
          key?: string
          order_id?: string
          value?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "order_inputs_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items: {
        Row: {
          delivery_days: number | null
          id: string
          lot_no: number
          order_id: string
          product_id: string | null
          qty: number
          service_id: string | null
          unit_price_cents: number
        }
        ComputedFields: never
        Insert: {
          delivery_days?: number | null
          id?: string
          lot_no?: number
          order_id: string
          product_id?: string | null
          qty?: number
          service_id?: string | null
          unit_price_cents: number
        }
        Update: {
          delivery_days?: number | null
          id?: string
          lot_no?: number
          order_id?: string
          product_id?: string | null
          qty?: number
          service_id?: string | null
          unit_price_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          accepted_at: string | null
          accepted_ip_hash: string | null
          brief: NonNullable<Json>
          client_id: string
          created_at: string
          currency: string
          deposit_percent: number
          id: string
          idempotency_key: string | null
          locale: string
          number: string
          public_token_hash: string | null
          quote_id: string | null
          signer_name: string | null
          source: string
          status: string
          terms_version: string | null
          total_cents: number
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_ip_hash?: string | null
          brief?: NonNullable<Json>
          client_id: string
          created_at?: string
          currency?: string
          deposit_percent?: number
          id?: string
          idempotency_key?: string | null
          locale?: string
          number?: string
          public_token_hash?: string | null
          quote_id?: string | null
          signer_name?: string | null
          source?: string
          status?: string
          terms_version?: string | null
          total_cents?: number
        }
        Update: {
          accepted_at?: string | null
          accepted_ip_hash?: string | null
          brief?: NonNullable<Json>
          client_id?: string
          created_at?: string
          currency?: string
          deposit_percent?: number
          id?: string
          idempotency_key?: string | null
          locale?: string
          number?: string
          public_token_hash?: string | null
          quote_id?: string | null
          signer_name?: string | null
          source?: string
          status?: string
          terms_version?: string | null
          total_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "orders_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          admin_note: string | null
          amount_cents: number
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string
          currency: string
          id: string
          invoice_id: string
          ip_hash: string | null
          operator: string | null
          payer_note: string | null
          proof_path: string | null
          provider: string
          provider_ref: string
          raw: NonNullable<Json>
          rejected_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          amount_cents: number
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          currency: string
          id?: string
          invoice_id: string
          ip_hash?: string | null
          operator?: string | null
          payer_note?: string | null
          proof_path?: string | null
          provider: string
          provider_ref: string
          raw?: NonNullable<Json>
          rejected_at?: string | null
          status?: string
        }
        Update: {
          admin_note?: string | null
          amount_cents?: number
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          currency?: string
          id?: string
          invoice_id?: string
          ip_hash?: string | null
          operator?: string | null
          payer_note?: string | null
          proof_path?: string | null
          provider?: string
          provider_ref?: string
          raw?: NonNullable<Json>
          rejected_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      plans: {
        Row: {
          active: boolean
          code: string
          created_at: string
          description: NonNullable<Json>
          id: string
          included: NonNullable<Json>
          interval: string
          name: NonNullable<Json>
          price_eur_cents: number | null
          price_mga: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          description?: NonNullable<Json>
          id?: string
          included?: NonNullable<Json>
          interval: string
          name: NonNullable<Json>
          price_eur_cents?: number | null
          price_mga: number
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          description?: NonNullable<Json>
          id?: string
          included?: NonNullable<Json>
          interval?: string
          name?: NonNullable<Json>
          price_eur_cents?: number | null
          price_mga?: number
        }
        Relationships: []
      }
      posts: {
        Row: {
          body: NonNullable<Json>
          cover_path: string | null
          created_at: string
          excerpt: NonNullable<Json>
          id: string
          published_at: string | null
          slug: string
          status: string
          tags: string[]
          title: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          body?: NonNullable<Json>
          cover_path?: string | null
          created_at?: string
          excerpt?: NonNullable<Json>
          id?: string
          published_at?: string | null
          slug: string
          status?: string
          tags?: string[]
          title?: NonNullable<Json>
        }
        Update: {
          body?: NonNullable<Json>
          cover_path?: string | null
          created_at?: string
          excerpt?: NonNullable<Json>
          id?: string
          published_at?: string | null
          slug?: string
          status?: string
          tags?: string[]
          title?: NonNullable<Json>
        }
        Relationships: []
      }
      products: {
        Row: {
          active: boolean
          cover_path: string | null
          created_at: string
          description: NonNullable<Json>
          files: NonNullable<Json>
          id: string
          kind: string
          languages: string[]
          price_eur_cents: number | null
          price_mga: number | null
          sectors: string[]
          slug: string
          title: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          cover_path?: string | null
          created_at?: string
          description?: NonNullable<Json>
          files?: NonNullable<Json>
          id?: string
          kind: string
          languages?: string[]
          price_eur_cents?: number | null
          price_mga?: number | null
          sectors?: string[]
          slug: string
          title: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          active?: boolean
          cover_path?: string | null
          created_at?: string
          description?: NonNullable<Json>
          files?: NonNullable<Json>
          id?: string
          kind?: string
          languages?: string[]
          price_eur_cents?: number | null
          price_mga?: number | null
          sectors?: string[]
          slug?: string
          title?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          country: string | null
          created_at: string
          full_name: string | null
          locale: string
          organisation: string | null
          phone: string | null
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          country?: string | null
          created_at?: string
          full_name?: string | null
          locale?: string
          organisation?: string | null
          phone?: string | null
          role?: string
          user_id: string
        }
        Update: {
          country?: string | null
          created_at?: string
          full_name?: string | null
          locale?: string
          organisation?: string | null
          phone?: string | null
          role?: string
          user_id?: string
        }
        Relationships: []
      }
      projects: {
        Row: {
          client_id: string
          contract_id: string
          created_at: string
          id: string
          status: string
          title: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          client_id: string
          contract_id: string
          created_at?: string
          id?: string
          status?: string
          title: NonNullable<Json>
        }
        Update: {
          client_id?: string
          contract_id?: string
          created_at?: string
          id?: string
          status?: string
          title?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "projects_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: true
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_items: {
        Row: {
          delivery_days: number
          id: string
          label: NonNullable<Json>
          lot_no: number
          position: number
          qty: number
          quote_id: string
          service_id: string | null
          unit_price_cents: number
        }
        ComputedFields: never
        Insert: {
          delivery_days?: number
          id?: string
          label: NonNullable<Json>
          lot_no?: number
          position?: number
          qty?: number
          quote_id: string
          service_id?: string | null
          unit_price_cents: number
        }
        Update: {
          delivery_days?: number
          id?: string
          label?: NonNullable<Json>
          lot_no?: number
          position?: number
          qty?: number
          quote_id?: string
          service_id?: string | null
          unit_price_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "quote_items_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_items_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      quotes: {
        Row: {
          accepted_at: string | null
          client_id: string
          created_at: string
          currency: string
          id: string
          lead_id: string | null
          locale: string
          notes: NonNullable<Json>
          number: string
          public_token_hash: string | null
          refusal_reason: string | null
          refused_at: string | null
          sent_at: string | null
          snapshot: Json | null
          status: string
          total_cents: number
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          client_id: string
          created_at?: string
          currency?: string
          id?: string
          lead_id?: string | null
          locale?: string
          notes?: NonNullable<Json>
          number?: string
          public_token_hash?: string | null
          refusal_reason?: string | null
          refused_at?: string | null
          sent_at?: string | null
          snapshot?: Json | null
          status?: string
          total_cents?: number
          valid_until?: string | null
        }
        Update: {
          accepted_at?: string | null
          client_id?: string
          created_at?: string
          currency?: string
          id?: string
          lead_id?: string | null
          locale?: string
          notes?: NonNullable<Json>
          number?: string
          public_token_hash?: string | null
          refusal_reason?: string | null
          refused_at?: string | null
          sent_at?: string | null
          snapshot?: Json | null
          status?: string
          total_cents?: number
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quotes_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      services: {
        Row: {
          active: boolean
          code: string
          created_at: string
          deliverables: NonNullable<Json>
          delivery_days: number
          description: NonNullable<Json>
          id: string
          name: NonNullable<Json>
          orderable: boolean
          price_eur_cents: number | null
          price_mga: number | null
          required_inputs: NonNullable<Json>
          sectors: string[]
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          deliverables?: NonNullable<Json>
          delivery_days?: number
          description?: NonNullable<Json>
          id?: string
          name: NonNullable<Json>
          orderable?: boolean
          price_eur_cents?: number | null
          price_mga?: number | null
          required_inputs?: NonNullable<Json>
          sectors?: string[]
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          deliverables?: NonNullable<Json>
          delivery_days?: number
          description?: NonNullable<Json>
          id?: string
          name?: NonNullable<Json>
          orderable?: boolean
          price_eur_cents?: number | null
          price_mga?: number | null
          required_inputs?: NonNullable<Json>
          sectors?: string[]
        }
        Relationships: []
      }
      site_settings: {
        Row: {
          key: string
          updated_at: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          value: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      subscription_reports: {
        Row: {
          created_at: string
          delivered_at: string | null
          due_at: string
          file_path: string | null
          id: string
          period: string
          subscription_id: string
          title: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivered_at?: string | null
          due_at: string
          file_path?: string | null
          id?: string
          period: string
          subscription_id: string
          title?: NonNullable<Json>
        }
        Update: {
          created_at?: string
          delivered_at?: string | null
          due_at?: string
          file_path?: string | null
          id?: string
          period?: string
          subscription_id?: string
          title?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "subscription_reports_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          accepted_at: string | null
          accepted_ip_hash: string | null
          billing_anchor: string | null
          cancel_at_period_end: boolean
          canceled_at: string | null
          client_id: string
          created_at: string
          currency: string
          current_period_end: string | null
          current_period_start: string | null
          id: string
          idempotency_key: string | null
          interval_months: number
          locale: string
          next_plan_id: string | null
          number: string
          period_no: number
          plan_id: string
          price_cents: number
          provider: string
          provider_sub_ref: string | null
          public_token_hash: string | null
          signer_name: string | null
          started_at: string
          status: string
          terms_version: string | null
          trial_ends_on: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_ip_hash?: string | null
          billing_anchor?: string | null
          cancel_at_period_end?: boolean
          canceled_at?: string | null
          client_id: string
          created_at?: string
          currency?: string
          current_period_end?: string | null
          current_period_start?: string | null
          id?: string
          idempotency_key?: string | null
          interval_months?: number
          locale?: string
          next_plan_id?: string | null
          number?: string
          period_no?: number
          plan_id: string
          price_cents: number
          provider?: string
          provider_sub_ref?: string | null
          public_token_hash?: string | null
          signer_name?: string | null
          started_at?: string
          status?: string
          terms_version?: string | null
          trial_ends_on?: string | null
        }
        Update: {
          accepted_at?: string | null
          accepted_ip_hash?: string | null
          billing_anchor?: string | null
          cancel_at_period_end?: boolean
          canceled_at?: string | null
          client_id?: string
          created_at?: string
          currency?: string
          current_period_end?: string | null
          current_period_start?: string | null
          id?: string
          idempotency_key?: string | null
          interval_months?: number
          locale?: string
          next_plan_id?: string | null
          number?: string
          period_no?: number
          plan_id?: string
          price_cents?: number
          provider?: string
          provider_sub_ref?: string | null
          public_token_hash?: string | null
          signer_name?: string | null
          started_at?: string
          status?: string
          terms_version?: string | null
          trial_ends_on?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_next_plan_id_fkey"
            columns: ["next_plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_events: {
        Row: {
          event_id: string
          id: number
          outcome: string
          payload: NonNullable<Json>
          provider: string
          received_at: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          id?: never
          outcome?: string
          payload?: NonNullable<Json>
          provider: string
          received_at?: string
        }
        Update: {
          event_id?: string
          id?: never
          outcome?: string
          payload?: NonNullable<Json>
          provider?: string
          received_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      catalog_items: {
        Row: {
          active: boolean | null
          billing_interval: string | null
          delivery_days: number | null
          description: Json | null
          item_type: string | null
          kind: string | null
          languages: string[] | null
          orderable: boolean | null
          price_eur_cents: number | null
          price_mga: number | null
          sectors: string[] | null
          slug: string | null
          title: Json | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      accept_quote: {
        Args: {
          p_actor: string
          p_body: Json
          p_deposit_percent: number
          p_quote_id: string
          p_terms_version: string
        }
        Returns: string
      }
      apply_subscription_payment: {
        Args: { p_actor: string; p_invoice_id: string; p_now?: string }
        Returns: undefined
      }
      change_subscription_plan: {
        Args: { p_actor: string; p_plan_code: string; p_sub_id: string }
        Returns: Json
      }
      confirm_payment: {
        Args: { p_actor: string; p_amount_cents: number; p_payment_id: string }
        Returns: Json
      }
      consume_download: {
        Args: {
          p_file_index?: number
          p_grant_id: string
          p_now?: string
          p_token_hash: string
        }
        Returns: Json
      }
      create_order: {
        Args: {
          p_body: Json
          p_brief: Json
          p_client: Json
          p_deposit_percent: number
          p_expected_total_cents: number
          p_idempotency_key: string
          p_ip_hash: string
          p_items: Json
          p_locale: string
          p_products?: Json
          p_signer_name: string
          p_terms_version: string
          p_token_hash: string
        }
        Returns: Json
      }
      create_product_order: {
        Args: {
          p_client: Json
          p_expected_total_cents: number
          p_idempotency_key: string
          p_ip_hash: string
          p_locale: string
          p_products: Json
          p_signer_name: string
          p_terms_version: string
          p_token_hash: string
        }
        Returns: Json
      }
      declare_payment: {
        Args: {
          p_actor: string
          p_amount_cents: number
          p_invoice_id: string
          p_ip_hash: string
          p_note: string
          p_operator: string
          p_provider: string
          p_ref: string
        }
        Returns: string
      }
      deliver_subscription_report: {
        Args: { p_actor: string; p_path: string; p_report_id: string }
        Returns: string
      }
      ensure_project: { Args: { p_contract_id: string }; Returns: string }
      expire_quotes: { Args: Record<PropertyKey, never>; Returns: number }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      issue_balance_invoice: {
        Args: { p_actor: string; p_contract_id: string }
        Returns: string
      }
      issue_subscription_invoice: {
        Args: {
          p_actor: string
          p_due: string
          p_period_start: string
          p_sub_id: string
        }
        Returns: string
      }
      link_client_to_user: {
        Args: { p_email: string; p_user_id: string }
        Returns: string
      }
      mark_deposit_received: {
        Args: { p_actor: string; p_contract_id: string }
        Returns: undefined
      }
      mark_invoice_paid: {
        Args: { p_actor: string; p_invoice_id: string }
        Returns: undefined
      }
      mark_lot_delivered: {
        Args: { p_actor: string; p_lot_id: string }
        Returns: undefined
      }
      next_doc_number: { Args: { p_kind: string }; Returns: string }
      owns_client: { Args: { c: string }; Returns: boolean }
      reactivate_subscription: {
        Args: { p_actor: string; p_sub_id: string }
        Returns: undefined
      }
      recompute_project: { Args: { p_project: string }; Returns: undefined }
      redeliver_lot: {
        Args: { p_actor: string; p_lot_id: string }
        Returns: undefined
      }
      reject_payment: {
        Args: { p_actor: string; p_payment_id: string; p_reason: string }
        Returns: undefined
      }
      renew_download_grant: {
        Args: {
          p_actor: string
          p_days?: number
          p_grant_id: string
          p_now?: string
        }
        Returns: Json
      }
      request_lot_correction: {
        Args: { p_actor: string; p_feedback: string; p_lot_id: string }
        Returns: undefined
      }
      request_subscription_cancel: {
        Args: { p_actor: string; p_now?: string; p_sub_id: string }
        Returns: Json
      }
      sign_contract: {
        Args: {
          p_actor: string
          p_contract_id: string
          p_ip_hash: string
          p_signer_name: string
        }
        Returns: string
      }
      start_first_lot_clock: {
        Args: { p_contract_id: string }
        Returns: undefined
      }
      sub_add_months: {
        Args: { p_date: string; p_months: number }
        Returns: string
      }
      sub_cancel_open_invoices: { Args: { p_sub: string }; Returns: number }
      sub_interval_months: { Args: { p_interval: string }; Returns: number }
      sub_midnight: { Args: { p_date: string }; Returns: string }
      sub_today: { Args: { p_now: string }; Returns: string }
      subscribe: {
        Args: {
          p_client: Json
          p_expected_price_cents: number
          p_idempotency_key: string
          p_ip_hash: string
          p_locale: string
          p_plan_code: string
          p_signer_name: string
          p_terms_version: string
          p_token_hash: string
          p_trial_days: number
        }
        Returns: Json
      }
      subscription_billing_run: {
        Args: { p_actor?: string; p_now?: string; p_only?: string }
        Returns: Json
      }
      validate_lot: {
        Args: { p_actor: string; p_lot_id: string }
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
