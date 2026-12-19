export const READ_ONLY_ENDPOINT = "https://ads-api.x.com/mcp?read_only=true";
export const WRITE_ENDPOINT = "https://ads-api.x.com/mcp";

export const DELETE_TOOLS = new Set([
  "delete_promoted_post",
  "delete_ads_object",
  "delete_custom_audience",
  "delete_do_not_reach_list",
  "delete_card",
  "delete_media_library_item",
  "delete_account_media",
  "delete_media_creative",
  "delete_web_event_tag",
  "delete_lead_form",
  "delete_app_event_tag",
  "delete_tracking_tag",
  "delete_app_list",
]);

export const READ_TOOLS = new Set([
  "list_ads_accounts",
  "get_account_access",
  "list_promotable_users",
  "get_ad_credit_balance",
  "list_campaigns",
  "get_campaign",
  "list_line_items",
  "get_line_item",
  "list_line_item_placements",
  "list_funding_instruments",
  "get_funding_instrument",
  "list_promoted_posts",
  "get_promoted_post",
  "list_account_posts",
  "get_active_entities",
  "get_account_stats",
  "get_campaign_reach",
  "search_targeting_interests",
  "search_targeting_locations",
  "search_targeting_options",
  "list_targeting_criteria",
  "get_targeting_criterion",
  "list_custom_audiences",
  "get_custom_audience",
  "list_custom_audience_targeted",
  "list_do_not_reach_lists",
  "list_cards",
  "get_card",
  "list_media_library",
  "get_media_library_item",
  "list_account_media",
  "get_account_media",
  "list_media_creatives",
  "get_media_creative",
  "list_post_previews",
  "get_media_upload_status",
  "get_pixel",
  "check_pixel_events",
  "list_web_event_tags",
  "list_lead_forms",
  "get_lead_form",
  "get_leads_export",
  "list_app_event_tags",
  "get_app_event_tag",
  "list_tracking_tags",
  "get_tracking_tag",
  "list_app_lists",
  "get_app_list",
  "get_promoted_post_appeal_eligibility",
]);

export const LAUNCH_WRITE_ALLOWLIST = new Set([
  "create_campaign",
  "create_line_item",
  "add_targeting_criterion",
  "batch_targeting_criteria",
  "create_card",
  "create_ad_post",
  "promote_post",
  "upload_ad_image",
  "create_media_library_item",
]);

export const ACTIVATE_WRITE_ALLOWLIST = new Set(["activate_line_item", "activate_campaign"]);

export const DELETE_WRITE_ALLOWLIST = DELETE_TOOLS;

export const BUDGET_WRITE_TOOLS = new Set([
  "create_campaign",
  "create_line_item",
  "update_campaign",
  "update_line_item",
]);

export function isDeleteTool(name: string): boolean {
  return name.startsWith("delete_") || DELETE_TOOLS.has(name);
}

export function isReadTool(name: string): boolean {
  return READ_TOOLS.has(name);
}
