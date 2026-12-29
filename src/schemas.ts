import { z } from "zod";

export const RoleSchema = z.enum(["sandbox", "scaling"]);
export const ObjectiveSchema = z.enum([
  "APP_ENGAGEMENTS",
  "APP_INSTALLS",
  "REACH",
  "FOLLOWERS",
  "ENGAGEMENTS",
  "VIDEO_VIEWS",
  "PREROLL_VIEWS",
  "WEBSITE_CLICKS",
]);
export const GoalSchema = z.enum([
  "APP_CLICKS",
  "APP_INSTALLS",
  "APP_PURCHASES",
  "ENGAGEMENT",
  "FOLLOWERS",
  "LINK_CLICKS",
  "MAX_REACH",
  "PREROLL",
  "PREROLL_STARTS",
  "REACH_WITH_ENGAGEMENT",
  "SITE_VISITS",
  "VIDEO_VIEW",
  "VIEW_3S_100PCT",
  "VIEW_6S",
  "VIEW_15S",
  "WEBSITE_CONVERSIONS",
]);
export const PlacementSchema = z.enum([
  "ALL_ON_TWITTER",
  "PUBLISHER_NETWORK",
  "TWITTER_PROFILE",
  "TWITTER_SEARCH",
  "TWITTER_TIMELINE",
  "SPOTLIGHT",
  "TREND",
]);

export const LimitsSchema = z.object({
  max_daily_budget_usd: z.number().positive(),
  max_total_budget_usd: z.number().positive(),
});

export const GoalsSchema = z.object({
  optimization_metric: z.string().min(1),
  success_metric: z.string().min(1),
  success_target: z.number(),
  attribution_window: z.string().min(1),
});

export const HypothesisSchema = z.object({
  id: z.string().min(1),
  variable_tested: z.enum(["targeting", "creative", "offer", "placement"]),
  statement: z.string().min(1),
});

export const TargetingSchema = z.object({
  locations: z.array(z.string()).default([]),
  interests: z.array(z.string()).optional(),
  keywords: z.array(z.string()).optional(),
  custom_audiences: z
    .array(
      z.object({
        id: z.string(),
        lookalike_of: z.string().optional(),
        matched_users_active_90d: z.number().optional(),
        exclude: z.boolean().optional(),
      }),
    )
    .optional(),
  lookalikes: z
    .array(
      z.object({
        id: z.string(),
        source_audience_id: z.string(),
        exclude: z.boolean().optional(),
      }),
    )
    .optional(),
});

export const CreativeSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  destination_url: z.string().url(),
  card_headline: z.string().optional(),
  image: z.string().optional(),
  video: z.string().optional(),
  video_duration_seconds: z.number().optional(),
});

export const LineItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  objective: ObjectiveSchema,
  product_type: z.enum(["PROMOTED_TWEETS", "PROMOTED_ACCOUNT", "MEDIA"]).default("PROMOTED_TWEETS"),
  placements: z.array(PlacementSchema).min(1),
  daily_budget_usd: z.number().positive(),
  total_budget_usd: z.number().positive(),
  goal: GoalSchema.optional(),
  bid_strategy: z.enum(["AUTO", "MAX", "TARGET"]).default("AUTO"),
  primary_web_event_tag: z.string().optional(),
  advertiser_domain: z.string().optional(),
  targeting: TargetingSchema,
  hypothesis: HypothesisSchema.optional(),
  creatives: z.array(CreativeSchema).min(1),
});

export const CampaignSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  role: z.string().min(1),
  objective: ObjectiveSchema,
  funding_instrument_id: z.string().min(1),
  daily_budget_usd: z.number().positive(),
  total_budget_usd: z.number().positive(),
  allow_publisher_network: z.boolean().optional().default(false),
  promoted_only: z.boolean().optional().default(true),
  line_items: z.array(LineItemSchema).min(1),
});

export const CampaignFileSchema = z.object({
  version: z.number().int().positive(),
  campaigns: z.array(CampaignSchema).min(1),
});

export const MetricsMapSchema = z.object({
  date_column: z.string(),
  campaign_column: z.string().optional(),
  ad_group_column: z.string().optional(),
  utm_campaign_column: z.string().optional(),
  utm_content_column: z.string().optional(),
  outcome_columns: z.array(z.string()).min(1),
  revenue_column: z.string().optional(),
});

export const LearningEntrySchema = z.object({
  hypothesis_id: z.string().min(1),
  date_window: z.object({
    from: z.string(),
    to: z.string(),
  }),
  settled_status: z.enum(["settled", "preliminary"]),
  role: RoleSchema,
  variable_tested: z.enum(["targeting", "creative", "offer", "placement"]),
  targeting_type: z.string().optional(),
  creative_angle: z.string().optional(),
  outcome: z.enum(["proven", "disproven", "inconclusive"]),
  optimization_result: z.string(),
  business_result: z.string(),
  takeaway: z.string(),
  next_step: z.string(),
});

export const LearningsFileSchema = z.object({
  version: z.number().int().positive(),
  learnings: z.array(LearningEntrySchema),
});

export const StateSchema = z.object({
  campaigns: z.record(z.string(), z.string()).default({}),
  line_items: z.record(z.string(), z.string()).default({}),
  targeting: z.record(z.string(), z.array(z.string())).default({}),
  cards: z.record(z.string(), z.string()).default({}),
  posts: z.record(z.string(), z.string()).default({}),
  promoted_posts: z.record(z.string(), z.string()).default({}),
  activated_campaigns: z.record(z.string(), z.boolean()).default({}),
  activated_line_items: z.record(z.string(), z.boolean()).default({}),
});

export type Limits = z.infer<typeof LimitsSchema>;
export type Goals = z.infer<typeof GoalsSchema>;
export type CampaignFile = z.infer<typeof CampaignFileSchema>;
export type Campaign = z.infer<typeof CampaignSchema>;
export type LineItem = z.infer<typeof LineItemSchema>;
export type Creative = z.infer<typeof CreativeSchema>;
export type MetricsMap = z.infer<typeof MetricsMapSchema>;
export type LearningEntry = z.infer<typeof LearningEntrySchema>;
export type LearningsFile = z.infer<typeof LearningsFileSchema>;
export type State = z.infer<typeof StateSchema>;
