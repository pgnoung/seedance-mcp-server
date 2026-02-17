#!/usr/bin/env node

/**
 * Seedance 2.0 MCP Server
 * 
 * Custom MCP Server for Seedance 2.0 (ByteDance) via xskill.ai (SuTui AI) API.
 * Supports text-to-video and image-to-video generation with multimodal inputs.
 * 
 * Model ID: st-ai/super-seed2
 * API Base: https://api.xskill.ai
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const API_BASE = "https://api.xskill.ai";
const MODEL_ID = "st-ai/super-seed2";

// Get API key from environment variable
function getApiKey() {
  const key = process.env.XSKILL_API_KEY;
  if (!key) {
    throw new Error("XSKILL_API_KEY environment variable is not set. Please set it with your xskill.ai API key.");
  }
  return key;
}

// Create a video generation task
async function createTask(params) {
  const apiKey = getApiKey();
  const response = await fetch(`${API_BASE}/api/v3/tasks/create`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: MODEL_ID,
      params: params,
      channel: null
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`API request failed (${response.status}): ${errorText}`);
  }

  return await response.json();
}

// Query task status
async function queryTask(taskId) {
  const apiKey = getApiKey();
  const response = await fetch(`${API_BASE}/api/v3/tasks/query`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({ task_id: taskId })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`API query failed (${response.status}): ${errorText}`);
  }

  return await response.json();
}

// Poll for task completion
async function waitForCompletion(taskId, maxWaitSeconds = 300) {
  const startTime = Date.now();
  const pollInterval = 5000; // 5 seconds

  while (true) {
    const elapsed = (Date.now() - startTime) / 1000;
    if (elapsed > maxWaitSeconds) {
      return {
        status: "timeout",
        message: `Task ${taskId} is still processing after ${maxWaitSeconds}s. You can check status later using the query_seedance_task tool.`,
        task_id: taskId
      };
    }

    const result = await queryTask(taskId);
    const status = result?.data?.status;

    if (status === "completed") {
      const videoUrl = result?.data?.result?.output?.images?.[0] || 
                       result?.data?.result?.output?.video_url ||
                       JSON.stringify(result?.data?.result?.output);
      return {
        status: "completed",
        video_url: videoUrl,
        task_id: taskId,
        full_result: result.data
      };
    } else if (status === "failed") {
      return {
        status: "failed",
        error: result?.data?.error || "Task failed",
        task_id: taskId
      };
    }

    // Still processing, wait before next poll
    await new Promise(resolve => setTimeout(resolve, pollInterval));
  }
}

// Create MCP Server
const server = new McpServer({
  name: "seedance-2.0",
  version: "1.0.0",
  description: "Seedance 2.0 (ByteDance) AI Video Generation via xskill.ai API"
});

// Tool 1: Generate video with text prompt (text-to-video)
server.tool(
  "seedance_text_to_video",
  "Generate a video from a text prompt using Seedance 2.0. Supports text-to-video generation with cinema-grade quality up to 2K resolution.",
  {
    prompt: z.string().describe("Text prompt describing the video to generate. Be descriptive about scene, motion, camera, lighting."),
    duration: z.number().min(4).max(15).default(5).describe("Video duration in seconds (4-15). Default: 5"),
    ratio: z.enum(["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]).default("16:9").describe("Aspect ratio. Default: 16:9"),
    speed_mode: z.enum(["fast", "standard"]).default("fast").describe("Speed mode: 'fast' (cheaper, faster) or 'standard' (higher quality). Default: fast"),
    wait_for_result: z.boolean().default(true).describe("Whether to wait for the video to complete (up to 5 min). Default: true")
  },
  async ({ prompt, duration, ratio, speed_mode, wait_for_result }) => {
    try {
      const params = {
        model: speed_mode === "fast" ? "seedance_2.0_fast" : "seedance_2.0",
        prompt: prompt,
        functionMode: "first_last_frames",
        filePaths: [],
        ratio: ratio,
        duration: duration
      };

      const createResult = await createTask(params);

      if (createResult.code !== 200) {
        return {
          content: [{ type: "text", text: `Error creating task: ${JSON.stringify(createResult)}` }]
        };
      }

      const taskId = createResult.data.task_id;
      const price = createResult.data.price;

      if (!wait_for_result) {
        return {
          content: [{
            type: "text",
            text: `Video generation task created successfully!\n\nTask ID: ${taskId}\nEstimated cost: ${price} credits\n\nUse the 'query_seedance_task' tool with this task_id to check the result.`
          }]
        };
      }

      // Wait for completion
      const result = await waitForCompletion(taskId);

      if (result.status === "completed") {
        return {
          content: [{
            type: "text",
            text: `Video generated successfully!\n\nVideo URL: ${result.video_url}\nTask ID: ${taskId}\nCost: ${price} credits\n\nYou can download or preview the video from the URL above.`
          }]
        };
      } else if (result.status === "timeout") {
        return {
          content: [{
            type: "text",
            text: `Video is still being generated (taking longer than expected).\n\nTask ID: ${taskId}\nCost: ${price} credits\n\nUse 'query_seedance_task' tool to check the result later.`
          }]
        };
      } else {
        return {
          content: [{
            type: "text",
            text: `Video generation failed.\n\nTask ID: ${taskId}\nError: ${result.error}`
          }]
        };
      }
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error: ${error.message}` }],
        isError: true
      };
    }
  }
);

// Tool 2: Generate video from image(s) (image-to-video)
server.tool(
  "seedance_image_to_video",
  "Generate a video from one or two images using Seedance 2.0. Provide a first frame image, or both first and last frame images for controlled animation.",
  {
    prompt: z.string().describe("Text prompt describing the desired motion and style for the video."),
    first_frame_url: z.string().url().describe("URL of the first frame image (must be a publicly accessible URL)."),
    last_frame_url: z.string().url().optional().describe("Optional URL of the last frame image for first-to-last frame animation."),
    duration: z.number().min(4).max(15).default(5).describe("Video duration in seconds (4-15). Default: 5"),
    ratio: z.enum(["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]).default("16:9").describe("Aspect ratio. Default: 16:9"),
    speed_mode: z.enum(["fast", "standard"]).default("fast").describe("Speed mode: 'fast' or 'standard'. Default: fast"),
    wait_for_result: z.boolean().default(true).describe("Whether to wait for the video to complete. Default: true")
  },
  async ({ prompt, first_frame_url, last_frame_url, duration, ratio, speed_mode, wait_for_result }) => {
    try {
      const filePaths = [first_frame_url];
      if (last_frame_url) {
        filePaths.push(last_frame_url);
      }

      const params = {
        model: speed_mode === "fast" ? "seedance_2.0_fast" : "seedance_2.0",
        prompt: prompt,
        functionMode: "first_last_frames",
        filePaths: filePaths,
        ratio: ratio,
        duration: duration
      };

      const createResult = await createTask(params);

      if (createResult.code !== 200) {
        return {
          content: [{ type: "text", text: `Error creating task: ${JSON.stringify(createResult)}` }]
        };
      }

      const taskId = createResult.data.task_id;
      const price = createResult.data.price;

      if (!wait_for_result) {
        return {
          content: [{
            type: "text",
            text: `Image-to-video task created!\n\nTask ID: ${taskId}\nCost: ${price} credits\n\nUse 'query_seedance_task' to check the result.`
          }]
        };
      }

      const result = await waitForCompletion(taskId);

      if (result.status === "completed") {
        return {
          content: [{
            type: "text",
            text: `Video generated from image(s) successfully!\n\nVideo URL: ${result.video_url}\nTask ID: ${taskId}\nCost: ${price} credits`
          }]
        };
      } else if (result.status === "timeout") {
        return {
          content: [{
            type: "text",
            text: `Video is still processing.\n\nTask ID: ${taskId}\nCost: ${price} credits\n\nUse 'query_seedance_task' to check later.`
          }]
        };
      } else {
        return {
          content: [{
            type: "text",
            text: `Video generation failed.\n\nTask ID: ${taskId}\nError: ${result.error}`
          }]
        };
      }
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error: ${error.message}` }],
        isError: true
      };
    }
  }
);

// Tool 3: Multimodal video generation (omni reference mode)
server.tool(
  "seedance_multimodal_video",
  "Generate a video using multimodal inputs (images + videos + audio) with Seedance 2.0 Omni Reference mode. Use @image_file_1, @video_file_1, @audio_file_1 in your prompt to reference the assets.",
  {
    prompt: z.string().describe("Text prompt with @ references. Use @image_file_1, @video_file_1, @audio_file_1 to reference uploaded assets. Example: '@image_file_1 character performs @video_file_1 motion, cinematic lighting'"),
    image_urls: z.array(z.string().url()).max(9).optional().describe("Array of image URLs (max 9). Referenced as @image_file_1, @image_file_2, etc."),
    video_urls: z.array(z.string().url()).max(3).optional().describe("Array of video URLs (max 3, total <= 15s). Referenced as @video_file_1, @video_file_2, etc."),
    audio_urls: z.array(z.string().url()).max(3).optional().describe("Array of audio URLs (max 3). Referenced as @audio_file_1, @audio_file_2, etc."),
    duration: z.number().min(4).max(15).default(5).describe("Video duration in seconds (4-15). Default: 5"),
    ratio: z.enum(["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]).default("16:9").describe("Aspect ratio. Default: 16:9"),
    speed_mode: z.enum(["fast", "standard"]).default("fast").describe("Speed mode. Default: fast"),
    wait_for_result: z.boolean().default(true).describe("Whether to wait for completion. Default: true")
  },
  async ({ prompt, image_urls, video_urls, audio_urls, duration, ratio, speed_mode, wait_for_result }) => {
    try {
      const params = {
        model: speed_mode === "fast" ? "seedance_2.0_fast" : "seedance_2.0",
        prompt: prompt,
        functionMode: "omni_reference",
        ratio: ratio,
        duration: duration
      };

      if (image_urls && image_urls.length > 0) params.image_files = image_urls;
      if (video_urls && video_urls.length > 0) params.video_files = video_urls;
      if (audio_urls && audio_urls.length > 0) params.audio_files = audio_urls;

      const createResult = await createTask(params);

      if (createResult.code !== 200) {
        return {
          content: [{ type: "text", text: `Error creating task: ${JSON.stringify(createResult)}` }]
        };
      }

      const taskId = createResult.data.task_id;
      const price = createResult.data.price;

      if (!wait_for_result) {
        return {
          content: [{
            type: "text",
            text: `Multimodal video task created!\n\nTask ID: ${taskId}\nCost: ${price} credits\n\nUse 'query_seedance_task' to check the result.`
          }]
        };
      }

      const result = await waitForCompletion(taskId);

      if (result.status === "completed") {
        return {
          content: [{
            type: "text",
            text: `Multimodal video generated successfully!\n\nVideo URL: ${result.video_url}\nTask ID: ${taskId}\nCost: ${price} credits`
          }]
        };
      } else if (result.status === "timeout") {
        return {
          content: [{
            type: "text",
            text: `Video is still processing.\n\nTask ID: ${taskId}\nCost: ${price} credits\n\nUse 'query_seedance_task' to check later.`
          }]
        };
      } else {
        return {
          content: [{
            type: "text",
            text: `Video generation failed.\n\nTask ID: ${taskId}\nError: ${result.error}`
          }]
        };
      }
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error: ${error.message}` }],
        isError: true
      };
    }
  }
);

// Tool 4: Query task status
server.tool(
  "query_seedance_task",
  "Check the status and result of a Seedance 2.0 video generation task by its task_id.",
  {
    task_id: z.string().describe("The task_id returned when the video generation task was created.")
  },
  async ({ task_id }) => {
    try {
      const result = await queryTask(task_id);
      const status = result?.data?.status;

      if (status === "completed") {
        const videoUrl = result?.data?.result?.output?.images?.[0] ||
                         result?.data?.result?.output?.video_url ||
                         JSON.stringify(result?.data?.result?.output);
        return {
          content: [{
            type: "text",
            text: `Task completed!\n\nVideo URL: ${videoUrl}\nTask ID: ${task_id}`
          }]
        };
      } else if (status === "failed") {
        return {
          content: [{
            type: "text",
            text: `Task failed.\n\nTask ID: ${task_id}\nError: ${result?.data?.error || "Unknown error"}`
          }]
        };
      } else {
        return {
          content: [{
            type: "text",
            text: `Task is still processing.\n\nTask ID: ${task_id}\nStatus: ${status}\n\nPlease try again in a few seconds.`
          }]
        };
      }
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error querying task: ${error.message}` }],
        isError: true
      };
    }
  }
);

// Start the server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Seedance 2.0 MCP Server running on stdio");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
