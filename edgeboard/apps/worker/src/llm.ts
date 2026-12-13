import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { ESTIMATE_SYSTEM_PROMPT, LlmEstimateSchema, buildEstimatePrompt, type EstimateRequest, type LlmEstimator } from "@edgeboard/core";
import type { Logger } from "./log.js";

/**
 * NEWS_LAG evidence analysis with Claude. Structured output is constrained to
 * LlmEstimateSchema by the API and validated again in core (validateEstimate),
 * which also checks that every claim cites a source we supplied.
 */
export class AnthropicEstimator implements LlmEstimator {
  private readonly client: Anthropic;
  constructor(
    private readonly model: string,
    private readonly log: Logger,
    client?: Anthropic,
  ) {
    this.client = client ?? new Anthropic();
  }

  async estimate(req: EstimateRequest): Promise<unknown> {
    const { prompt } = buildEstimatePrompt(req);
    const response = await this.client.messages.parse({
      model: this.model,
      max_tokens: 4000,
      system: [{ type: "text", text: ESTIMATE_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
      output_config: { effort: "medium", format: zodOutputFormat(LlmEstimateSchema) },
      messages: [{ role: "user", content: prompt }],
    });
    if (response.stop_reason === "refusal") {
      this.log.warn("llm refusal", { marketId: req.market.id });
      return { status: "insufficient_evidence", probability: null, low: null, high: null, confidence: 0, claims: [], what_would_change_mind: [], summary: "model declined" };
    }
    if (response.stop_reason === "max_tokens") throw new Error("llm output truncated");
    return response.parsed_output;
  }
}
