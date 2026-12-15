
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "ai_calls": {
                  Row: {
                    "actor": string | null,"cache_read_tokens": number,"duration_ms": number,"error": string,"id": number,"input_tokens": number,"kind": string,"model": string,"ok": boolean,"output_tokens": number,"ts": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor"?: string | null,"cache_read_tokens"?: number,"duration_ms"?: number,"error"?: string,"id"?: never,"input_tokens"?: number,"kind": string,"model"?: string,"ok"?: boolean,"output_tokens"?: number,"ts"?: string
                  }
                  Update: {
                    "actor"?: string | null,"cache_read_tokens"?: number,"duration_ms"?: number,"error"?: string,"id"?: never,"input_tokens"?: number,"kind"?: string,"model"?: string,"ok"?: boolean,"output_tokens"?: number,"ts"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_calls_actor_fkey"
      columns: ["actor"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"app_settings": {
                  Row: {
                    "id": boolean,"room_rules": NonNullable<Json>,"settings": NonNullable<Json>,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"room_rules"?: NonNullable<Json>,"settings"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"room_rules"?: NonNullable<Json>,"settings"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "app_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"appointment_items": {
                  Row: {
                    "appointment_id": number,"from_remarks": boolean,"id": number,"note": string,"position": number,"qty": number,"raw_text": string,"session_no": number | null,"session_total": number | null,"treatment_code": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "appointment_id": number,"from_remarks"?: boolean,"id"?: never,"note"?: string,"position"?: number,"qty"?: number,"raw_text"?: string,"session_no"?: number | null,"session_total"?: number | null,"treatment_code"?: string | null
                  }
                  Update: {
                    "appointment_id"?: number,"from_remarks"?: boolean,"id"?: never,"note"?: string,"position"?: number,"qty"?: number,"raw_text"?: string,"session_no"?: number | null,"session_total"?: number | null,"treatment_code"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "appointment_items_appointment_id_fkey"
      columns: ["appointment_id"]
isOneToOne: false
      referencedRelation: "appointments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointment_items_treatment_code_fkey"
      columns: ["treatment_code"]
isOneToOne: false
      referencedRelation: "treatments"
      referencedColumns: ["code"]
    }
                  ]
                },"appointments": {
                  Row: {
                    "agent": string,"alt_names": (string)[],"appt_date": string,"created_at": string,"created_by": string | null,"created_via": string,"customer_key": string,"customer_name": string,"deleted_at": string | null,"doc_refs": (string)[],"doctor": string | null,"group_id": string | null,"id": number,"list_doctor": string | null,"member_code": string,"needs_review": boolean,"nric": string,"nric_masked": string,"package_text": string,"raw_text": string,"remarks": string,"review_notes": (string)[],"room": string,"room_id": number | null,"room_staff": string,"sheet_ref": string,"source": string,"source_key": string | null,"status": string,"status_source": string,"tags": (string)[],"time_end": string | null,"time_start": string | null,"time_text": string,"treatment_text": string,"updated_at": string,"updated_by": string | null,"updated_via": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agent"?: string,"alt_names"?: (string)[],"appt_date": string,"created_at"?: string,"created_by"?: string | null,"created_via"?: string,"customer_key"?: string,"customer_name": string,"deleted_at"?: string | null,"doc_refs"?: (string)[],"doctor"?: string | null,"group_id"?: string | null,"id"?: never,"list_doctor"?: string | null,"member_code"?: string,"needs_review"?: boolean,"nric"?: string,"nric_masked"?: string,"package_text"?: string,"raw_text"?: string,"remarks"?: string,"review_notes"?: (string)[],"room"?: string,"room_id"?: number | null,"room_staff"?: string,"sheet_ref"?: string,"source"?: string,"source_key"?: string | null,"status"?: string,"status_source"?: string,"tags"?: (string)[],"time_end"?: string | null,"time_start"?: string | null,"time_text"?: string,"treatment_text"?: string,"updated_at"?: string,"updated_by"?: string | null,"updated_via"?: string
                  }
                  Update: {
                    "agent"?: string,"alt_names"?: (string)[],"appt_date"?: string,"created_at"?: string,"created_by"?: string | null,"created_via"?: string,"customer_key"?: string,"customer_name"?: string,"deleted_at"?: string | null,"doc_refs"?: (string)[],"doctor"?: string | null,"group_id"?: string | null,"id"?: never,"list_doctor"?: string | null,"member_code"?: string,"needs_review"?: boolean,"nric"?: string,"nric_masked"?: string,"package_text"?: string,"raw_text"?: string,"remarks"?: string,"review_notes"?: (string)[],"room"?: string,"room_id"?: number | null,"room_staff"?: string,"sheet_ref"?: string,"source"?: string,"source_key"?: string | null,"status"?: string,"status_source"?: string,"tags"?: (string)[],"time_end"?: string | null,"time_start"?: string | null,"time_text"?: string,"treatment_text"?: string,"updated_at"?: string,"updated_by"?: string | null,"updated_via"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "appointments_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor": string | null,"detail": Json | null,"entity": string | null,"entity_id": string | null,"id": number,"ts": string,"via": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor"?: string | null,"detail"?: Json | null,"entity"?: string | null,"entity_id"?: string | null,"id"?: never,"ts"?: string,"via"?: string
                  }
                  Update: {
                    "action"?: string,"actor"?: string | null,"detail"?: Json | null,"entity"?: string | null,"entity_id"?: string | null,"id"?: never,"ts"?: string,"via"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_log_actor_fkey"
      columns: ["actor"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"do_lines": {
                  Row: {
                    "customer_key": string,"customer_name": string,"delivery_status": string,"do_no": string | null,"doc_no": string,"first_upload_id": number | null,"foc_delivered": number,"foc_left": number,"id": number,"line_key": string,"member_code": string,"product_code": string,"product_name": string,"qty_delivered": number,"qty_left": number,"trxn_date": string,"updated_at": string,"upload_id": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "customer_key"?: string,"customer_name"?: string,"delivery_status"?: string,"do_no"?: string | null,"doc_no": string,"first_upload_id"?: number | null,"foc_delivered"?: number,"foc_left"?: number,"id"?: never,"line_key": string,"member_code"?: string,"product_code"?: string,"product_name"?: string,"qty_delivered"?: number,"qty_left"?: number,"trxn_date": string,"updated_at"?: string,"upload_id"?: number | null
                  }
                  Update: {
                    "customer_key"?: string,"customer_name"?: string,"delivery_status"?: string,"do_no"?: string | null,"doc_no"?: string,"first_upload_id"?: number | null,"foc_delivered"?: number,"foc_left"?: number,"id"?: never,"line_key"?: string,"member_code"?: string,"product_code"?: string,"product_name"?: string,"qty_delivered"?: number,"qty_left"?: number,"trxn_date"?: string,"updated_at"?: string,"upload_id"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "do_lines_first_upload_id_fkey"
      columns: ["first_upload_id"]
isOneToOne: false
      referencedRelation: "do_uploads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "do_lines_upload_id_fkey"
      columns: ["upload_id"]
isOneToOne: false
      referencedRelation: "do_uploads"
      referencedColumns: ["id"]
    }
                  ]
                },"do_uploads": {
                  Row: {
                    "date_max": string | null,"date_min": string | null,"doc_count": number,"file_sha256": string,"filename": string,"id": number,"inserted": number,"line_count": number,"removed": number,"updated": number,"uploaded_at": string,"uploaded_by": string | null,"warnings": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "date_max"?: string | null,"date_min"?: string | null,"doc_count"?: number,"file_sha256"?: string,"filename"?: string,"id"?: never,"inserted"?: number,"line_count"?: number,"removed"?: number,"updated"?: number,"uploaded_at"?: string,"uploaded_by"?: string | null,"warnings"?: (string)[]
                  }
                  Update: {
                    "date_max"?: string | null,"date_min"?: string | null,"doc_count"?: number,"file_sha256"?: string,"filename"?: string,"id"?: never,"inserted"?: number,"line_count"?: number,"removed"?: number,"updated"?: number,"uploaded_at"?: string,"uploaded_by"?: string | null,"warnings"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "do_uploads_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"doctors": {
                  Row: {
                    "active": boolean,"color": string,"id": number,"name": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"color"?: string,"id"?: never,"name": string,"sort_order"?: number
                  }
                  Update: {
                    "active"?: boolean,"color"?: string,"id"?: never,"name"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "active": boolean,"created_at": string,"created_by": string | null,"email": string,"full_name": string,"id": string,"role": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"created_by"?: string | null,"email": string,"full_name"?: string,"id": string,"role"?: string,"updated_at"?: string
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"created_by"?: string | null,"email"?: string,"full_name"?: string,"id"?: string,"role"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"resolutions": {
                  Row: {
                    "active": boolean,"appointment_id": number | null,"do_line_key": string | null,"id": number,"note": string,"resolution": string,"resolved_at": string,"resolved_by": string | null,"target": string,"treatment_code": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"appointment_id"?: number | null,"do_line_key"?: string | null,"id"?: never,"note"?: string,"resolution": string,"resolved_at"?: string,"resolved_by"?: string | null,"target": string,"treatment_code"?: string
                  }
                  Update: {
                    "active"?: boolean,"appointment_id"?: number | null,"do_line_key"?: string | null,"id"?: never,"note"?: string,"resolution"?: string,"resolved_at"?: string,"resolved_by"?: string | null,"target"?: string,"treatment_code"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "resolutions_appointment_id_fkey"
      columns: ["appointment_id"]
isOneToOne: false
      referencedRelation: "appointments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "resolutions_resolved_by_fkey"
      columns: ["resolved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"rooms": {
                  Row: {
                    "active": boolean,"id": number,"name": string,"name_key": string,"note": string,"pax": number | null,"sort_order": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"id"?: never,"name": string,"name_key": string,"note"?: string,"pax"?: number | null,"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"id"?: never,"name"?: string,"name_key"?: string,"note"?: string,"pax"?: number | null,"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "rooms_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"treatment_aliases": {
                  Row: {
                    "alias": string,"code": string,"created_at": string,"created_by": string | null,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "alias": string,"code": string,"created_at"?: string,"created_by"?: string | null,"source"?: string
                  }
                  Update: {
                    "alias"?: string,"code"?: string,"created_at"?: string,"created_by"?: string | null,"source"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "treatment_aliases_code_fkey"
      columns: ["code"]
isOneToOne: false
      referencedRelation: "treatments"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "treatment_aliases_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"treatments": {
                  Row: {
                    "active": boolean,"category": string,"code": string,"name": string,"notes": string,"product_codes": (string)[],"related_product_codes": (string)[],"requires_do": boolean,"source": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"category"?: string,"code": string,"name": string,"notes"?: string,"product_codes"?: (string)[],"related_product_codes"?: (string)[],"requires_do"?: boolean,"source"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"category"?: string,"code"?: string,"name"?: string,"notes"?: string,"product_codes"?: (string)[],"related_product_codes"?: (string)[],"requires_do"?: boolean,"source"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "treatments_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "add_treatment_alias":
{ Args: { "p_alias": string,"p_code": string,"p_source"?: string }; Returns: undefined
                           },
"admin_upsert_profile":
{ Args: { "p_active"?: boolean,"p_email": string,"p_full_name": string,"p_role": string,"p_user_id": string }; Returns: undefined
                           },
"apply_sheet_import":
{ Args: { "p_filename": string,"p_inserts": Json,"p_removed": (number)[],"p_summary": Json,"p_updates": Json }; Returns: Json
                           },
"claim_first_admin":
{ Args: { "p_email": string,"p_full_name": string,"p_user_id": string }; Returns: undefined
                           },
"clear_resolutions":
{ Args: { "p_appointment_id"?: number,"p_line_key"?: string,"p_treatment_code"?: string }; Returns: number
                           },
"create_appointments":
{ Args: { "p_appts": Json,"p_via"?: string }; Returns: (number)[]
                           },
"delete_appointment":
{ Args: { "p_id": number }; Returns: undefined
                           },
"delete_room":
{ Args: { "p_id": number }; Returns: undefined
                           },
"import_catalog":
{ Args: { "p_filename"?: string,"p_rows": Json }; Returns: Json
                           },
"import_do_listing":
{ Args: { "p_filename": string,"p_lines": Json,"p_sha256": string,"p_warnings"?: (string)[] }; Returns: Json
                           },
"log_ai_call":
{ Args: { "p_cache_read_tokens": number,"p_duration_ms": number,"p_error"?: string,"p_input_tokens": number,"p_kind": string,"p_model": string,"p_ok": boolean,"p_output_tokens": number }; Returns: undefined
                           },
"resolve_item":
{ Args: { "p_appointment_id": number,"p_do_line_key"?: string,"p_note"?: string,"p_resolution": string,"p_treatment_code": string,"p_via"?: string }; Returns: number
                           },
"resolve_line":
{ Args: { "p_line_key": string,"p_note"?: string,"p_resolution": string }; Returns: number
                           },
"restore_appointment":
{ Args: { "p_id": number }; Returns: undefined
                           },
"reveal_nric":
{ Args: { "p_id": number }; Returns: string
                           },
"set_appointment_group":
{ Args: { "p_id": number,"p_with"?: number }; Returns: undefined
                           },
"set_appointment_remarks":
{ Args: { "p_id": number,"p_remarks": string,"p_via"?: string }; Returns: undefined
                           },
"set_appointment_room":
{ Args: { "p_id": number,"p_join"?: number,"p_room_id": number,"p_via"?: string }; Returns: undefined
                           },
"set_appointment_status":
{ Args: { "p_id": number,"p_status": string,"p_via"?: string }; Returns: undefined
                           },
"set_doc_refs":
{ Args: { "p_doc_refs": (string)[],"p_id": number }; Returns: undefined
                           },
"sheet_import_existing":
{ Args: { "p_dates": (string)[],"p_keys"?: (string)[] }; Returns: Json
                           },
"update_appointment":
{ Args: { "p_appt": Json,"p_id": number,"p_via"?: string }; Returns: undefined
                           },
"update_room_rules":
{ Args: { "p_default_minutes": number,"p_one_group": boolean }; Returns: undefined
                           },
"update_settings":
{ Args: { "p_settings": Json }; Returns: undefined
                           },
"upsert_doctor":
{ Args: { "p_active"?: boolean,"p_color"?: string,"p_id": number,"p_name": string,"p_sort_order"?: number }; Returns: number
                           },
"upsert_room":
{ Args: { "p_active"?: boolean,"p_id": number,"p_name": string,"p_note"?: string,"p_pax"?: number,"p_sort_order"?: number }; Returns: number
                           },
"upsert_treatment":
{ Args: { "p_active"?: boolean,"p_aliases"?: (string)[],"p_category"?: string,"p_code": string,"p_name": string,"p_notes"?: string,"p_product_codes"?: (string)[],"p_related_product_codes"?: (string)[],"p_requires_do"?: boolean }; Returns: undefined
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

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const
