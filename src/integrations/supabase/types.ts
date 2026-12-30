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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      ads: {
        Row: {
          activo: boolean
          created_at: string
          id: string
          orden: number
          url: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          created_at?: string
          id?: string
          orden?: number
          url: string
        }
        Update: {
          activo?: boolean
          created_at?: string
          id?: string
          orden?: number
          url?: string
        }
        Relationships: []
      }
      alerts: {
        Row: {
          activo: boolean
          cause: number
          created_at: string
          description: string
          effect: number
          end_at: string | null
          feed: string
          header: string
          id: string
          route_ids: string[]
          start_at: string
          stop_ids: string[]
          url: string | null
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          cause?: number
          created_at?: string
          description?: string
          effect?: number
          end_at?: string | null
          feed?: string
          header: string
          id?: string
          route_ids?: string[]
          start_at?: string
          stop_ids?: string[]
          url?: string | null
        }
        Update: {
          activo?: boolean
          cause?: number
          created_at?: string
          description?: string
          effect?: number
          end_at?: string | null
          feed?: string
          header?: string
          id?: string
          route_ids?: string[]
          start_at?: string
          stop_ids?: string[]
          url?: string | null
        }
        Relationships: []
      }
      app_push_deliveries: {
        Row: {
          alert_id: string
          attempts: number
          available_at: string
          id: string
          locked_until: string | null
          provider_status: number | null
          sent_at: string | null
          state: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          alert_id: string
          attempts?: number
          available_at?: string
          id?: string
          locked_until?: string | null
          provider_status?: number | null
          sent_at?: string | null
          state?: string
          token_hash: string
        }
        Update: {
          alert_id?: string
          attempts?: number
          available_at?: string
          id?: string
          locked_until?: string | null
          provider_status?: number | null
          sent_at?: string | null
          state?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_push_deliveries_alert_id_fkey"
            columns: ["alert_id"]
            isOneToOne: false
            referencedRelation: "alerts"
            referencedColumns: ["id"]
          },
        ]
      }
      app_push_subscriptions: {
        Row: {
          app_id: string
          lines: string[]
          platform: string
          token: string
          token_hash: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          app_id: string
          lines?: string[]
          platform: string
          token: string
          token_hash: string
          updated_at?: string
        }
        Update: {
          app_id?: string
          lines?: string[]
          platform?: string
          token?: string
          token_hash?: string
          updated_at?: string
        }
        Relationships: []
      }
      health_observations: {
        Row: {
          checks: NonNullable<Json>
          id: string
          observed_at: string
          source: string
          status: string
          took_ms: number
          trips: number | null
          vehicle_state: string
          vehicles: number | null
        }
        ComputedFields: never
        Insert: {
          checks?: NonNullable<Json>
          id?: string
          observed_at?: string
          source?: string
          status: string
          took_ms?: number
          trips?: number | null
          vehicle_state: string
          vehicles?: number | null
        }
        Update: {
          checks?: NonNullable<Json>
          id?: string
          observed_at?: string
          source?: string
          status?: string
          took_ms?: number
          trips?: number | null
          vehicle_state?: string
          vehicles?: number | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      claim_app_push_batch: {
        Args: Record<PropertyKey, never>
        Returns: {
          alert_id: string
          attempts: number
          delivery_id: string
          description: string
          header: string
          token: string
          token_hash: string
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "user"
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
      app_role: ["admin", "user"],
    },
  },
} as const
