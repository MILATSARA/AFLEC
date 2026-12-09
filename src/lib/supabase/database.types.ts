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
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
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
