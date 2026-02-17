#!/usr/bin/env node

/**
 * Seedance 2.0 MCP Server (SSE + Streamable HTTP)
 * 
 * Custom MCP Server for Seedance 2.0 (ByteDance) via xskill.ai (SuTui AI) API.
 * Supports text-to-video and image-to-video generation with multimodal inputs.
 * 
 * This version uses SSE and Streamable HTTP transport for Manus Custom MCP integration.
 * 
 * Model ID: st-ai/super-seed2
 * API Base: https://api.xskill.ai
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import express from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";

const API_BASE = "https://api.xskill.ai";
const MODEL_ID = "st-ai/super-seed2";
const PORT = process.env.PORT || 3000;

// Get API key from environment variable
function getApiKey() {
  const key = process.env.XSKILL_API_KEY;
  if (!key) {
    throw new Error("XSKILL_API_KEY environment variable is not set.");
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
  const pollInterval = 5000;

  while (true) {
    const elapsed = (Date.now() - startTime) / 1000;
    if (elapsed > maxWaitSeconds) {
      return {
        status: "timeout",
        message: `Task ${taskId} is still processing after ${maxWaitSeconds}s. Use query_seedance_task to check later.`,
        task_id: taskId
      };
    }

    const result = await queryTask(taskId);
    const status = result?.data?.status;

    if (status === "completed") {
      const videoUrl = result?.data?.result?.output?.images?.[0] || 
                       result?.data?.result?.output?.video_url ||
                       JSON.stringify(result?.data?.result?.output);
      return { status: "completed", video_url: videoUrl, task_id: taskId, full_result: result.data };
    } else if (status === "failed") {
      return { status: "failed", error: result?.data?.error || "Task failed", task_id: taskId };
    }

    await new Promise(resolve => setTimeout(resolve, pollInterval));
  }
}

// ============================================================
// Create MCP Server with tools
// ============================================================
function createMcpServer() {
  const server = new McpServer({
    name: "seedance-2.0",
    version: "1.0.0",
    description: "Seedance 2.0 (ByteDance) AI Video Generation via xskill.ai API"
  });

  // Tool 1: Text-to-Video
  server.tool(
    "seedance_text_to_video",
    "Generate a video from a text prompt using Seedance 2.0. Cinema-grade quality up to 2K resolution.",
    {
      prompt: z.string().describe("Text prompt describing the video to generate."),
      duration: z.number().min(4).max(15).default(5).describe("Video duration in seconds (4-15). Default: 5"),
      ratio: z.enum(["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]).default("16:9").describe("Aspect ratio. Default: 16:9"),
      speed_mode: z.enum(["fast", "standard"]).default("fast").describe("Speed mode. Default: fast"),
      wait_for_result: z.boolean().default(true).describe("Wait for completion. Default: true")
    },
    async ({ prompt, duration, ratio, speed_mode, wait_for_result }) => {
      try {
        const params = {
          model: speed_mode === "fast" ? "seedance_2.0_fast" : "seedance_2.0",
          prompt, functionMode: "first_last_frames", filePaths: [], ratio, duration
        };
        const createResult = await createTask(params);
        if (createResult.code !== 200) {
          return { content: [{ type: "text", text: `Error: ${JSON.stringify(createResult)}` }] };
        }
        const taskId = createResult.data.task_id;
        const price = createResult.data.price;

        if (!wait_for_result) {
          return { content: [{ type: "text", text: `Task created! ID: ${taskId}, Cost: ${price} credits. Use query_seedance_task to check.` }] };
        }

        const result = await waitForCompletion(taskId);
        if (result.status === "completed") {
          return { content: [{ type: "text", text: `Video ready!\n\nURL: ${result.video_url}\nTask ID: ${taskId}\nCost: ${price} credits` }] };
        } else if (result.status === "timeout") {
          return { content: [{ type: "text", text: `Still processing. Task ID: ${taskId}. Use query_seedance_task to check later.` }] };
        } else {
          return { content: [{ type: "text", text: `Failed. Task ID: ${taskId}. Error: ${result.error}` }] };
        }
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error.message}` }], isError: true };
      }
    }
  );

  // Tool 2: Image-to-Video
  server.tool(
    "seedance_image_to_video",
    "Generate a video from one or two images using Seedance 2.0.",
    {
      prompt: z.string().describe("Text prompt describing the desired motion."),
      first_frame_url: z.string().url().describe("URL of the first frame image."),
      last_frame_url: z.string().url().optional().describe("Optional URL of the last frame image."),
      duration: z.number().min(4).max(15).default(5).describe("Duration (4-15s). Default: 5"),
      ratio: z.enum(["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]).default("16:9").describe("Aspect ratio. Default: 16:9"),
      speed_mode: z.enum(["fast", "standard"]).default("fast").describe("Speed mode. Default: fast"),
      wait_for_result: z.boolean().default(true).describe("Wait for completion. Default: true")
    },
    async ({ prompt, first_frame_url, last_frame_url, duration, ratio, speed_mode, wait_for_result }) => {
      try {
        const filePaths = [first_frame_url];
        if (last_frame_url) filePaths.push(last_frame_url);

        const params = {
          model: speed_mode === "fast" ? "seedance_2.0_fast" : "seedance_2.0",
          prompt, functionMode: "first_last_frames", filePaths, ratio, duration
        };
        const createResult = await createTask(params);
        if (createResult.code !== 200) {
          return { content: [{ type: "text", text: `Error: ${JSON.stringify(createResult)}` }] };
        }
        const taskId = createResult.data.task_id;
        const price = createResult.data.price;

        if (!wait_for_result) {
          return { content: [{ type: "text", text: `Task created! ID: ${taskId}, Cost: ${price} credits.` }] };
        }

        const result = await waitForCompletion(taskId);
        if (result.status === "completed") {
          return { content: [{ type: "text", text: `Video ready!\n\nURL: ${result.video_url}\nTask ID: ${taskId}\nCost: ${price} credits` }] };
        } else if (result.status === "timeout") {
          return { content: [{ type: "text", text: `Still processing. Task ID: ${taskId}.` }] };
        } else {
          return { content: [{ type: "text", text: `Failed. Error: ${result.error}` }] };
        }
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error.message}` }], isError: true };
      }
    }
  );

  // Tool 3: Multimodal Video (Omni Reference)
  server.tool(
    "seedance_multimodal_video",
    "Generate a video using multimodal inputs (images + videos + audio) with Seedance 2.0 Omni Reference mode.",
    {
      prompt: z.string().describe("Prompt with @ references (e.g. @image_file_1, @video_file_1, @audio_file_1)."),
      image_urls: z.array(z.string().url()).max(9).optional().describe("Image URLs (max 9)."),
      video_urls: z.array(z.string().url()).max(3).optional().describe("Video URLs (max 3)."),
      audio_urls: z.array(z.string().url()).max(3).optional().describe("Audio URLs (max 3)."),
      duration: z.number().min(4).max(15).default(5).describe("Duration (4-15s). Default: 5"),
      ratio: z.enum(["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]).default("16:9").describe("Aspect ratio. Default: 16:9"),
      speed_mode: z.enum(["fast", "standard"]).default("fast").describe("Speed mode. Default: fast"),
      wait_for_result: z.boolean().default(true).describe("Wait for completion. Default: true")
    },
    async ({ prompt, image_urls, video_urls, audio_urls, duration, ratio, speed_mode, wait_for_result }) => {
      try {
        const params = {
          model: speed_mode === "fast" ? "seedance_2.0_fast" : "seedance_2.0",
          prompt, functionMode: "omni_reference", ratio, duration
        };
        if (image_urls?.length) params.image_files = image_urls;
        if (video_urls?.length) params.video_files = video_urls;
        if (audio_urls?.length) params.audio_files = audio_urls;

        const createResult = await createTask(params);
        if (createResult.code !== 200) {
          return { content: [{ type: "text", text: `Error: ${JSON.stringify(createResult)}` }] };
        }
        const taskId = createResult.data.task_id;
        const price = createResult.data.price;

        if (!wait_for_result) {
          return { content: [{ type: "text", text: `Task created! ID: ${taskId}, Cost: ${price} credits.` }] };
        }

        const result = await waitForCompletion(taskId);
        if (result.status === "completed") {
          return { content: [{ type: "text", text: `Video ready!\n\nURL: ${result.video_url}\nTask ID: ${taskId}\nCost: ${price} credits` }] };
        } else if (result.status === "timeout") {
          return { content: [{ type: "text", text: `Still processing. Task ID: ${taskId}.` }] };
        } else {
          return { content: [{ type: "text", text: `Failed. Error: ${result.error}` }] };
        }
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error.message}` }], isError: true };
      }
    }
  );

  // Tool 4: Query Task Status
  server.tool(
    "query_seedance_task",
    "Check the status of a Seedance 2.0 video generation task.",
    {
      task_id: z.string().describe("The task_id to check.")
    },
    async ({ task_id }) => {
      try {
        const result = await queryTask(task_id);
        const status = result?.data?.status;

        if (status === "completed") {
          const videoUrl = result?.data?.result?.output?.images?.[0] || result?.data?.result?.output?.video_url || JSON.stringify(result?.data?.result?.output);
          return { content: [{ type: "text", text: `Completed!\n\nURL: ${videoUrl}\nTask ID: ${task_id}` }] };
        } else if (status === "failed") {
          return { content: [{ type: "text", text: `Failed. Error: ${result?.data?.error || "Unknown"}` }] };
        } else {
          return { content: [{ type: "text", text: `Still processing. Status: ${status}. Try again later.` }] };
        }
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error.message}` }], isError: true };
      }
    }
  );

  return server;
}

// ============================================================
// Express App with SSE + Streamable HTTP Transport
// ============================================================
const app = express();
app.use(express.json());

// Store transports by session ID
const transports = {};

// Health check endpoint
app.get("/health", (req, res) => {
  res.json({ status: "ok", server: "seedance-2.0-mcp", version: "1.0.0" });
});

// ---- Streamable HTTP Transport (new protocol) ----
app.all("/mcp", async (req, res) => {
  try {
    const sessionId = req.headers["mcp-session-id"];
    let transport;

    if (sessionId && transports[sessionId]) {
      const existing = transports[sessionId];
      if (existing instanceof StreamableHTTPServerTransport) {
        transport = existing;
      } else {
        res.status(400).json({ error: "Invalid session" });
        return;
      }
    } else if (req.method === "GET" || (req.method === "POST" && isInitializeRequest(req.body))) {
      transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (sid) => {
          transports[sid] = transport;
        }
      });

      transport.onclose = () => {
        const sid = Object.keys(transports).find(k => transports[k] === transport);
        if (sid) delete transports[sid];
      };

      const server = createMcpServer();
      await server.connect(transport);
    } else {
      res.status(400).json({ error: "No valid session. Send an initialize request first." });
      return;
    }

    await transport.handleRequest(req, res);
  } catch (error) {
    console.error("Error handling /mcp:", error);
    if (!res.headersSent) {
      res.status(500).json({ error: "Internal server error" });
    }
  }
});

// ---- SSE Transport (legacy protocol, for broader compatibility) ----
app.get("/sse", async (req, res) => {
  try {
    const transport = new SSEServerTransport("/messages", res);
    transports[transport._sessionId] = transport;

    transport.onclose = () => {
      delete transports[transport._sessionId];
    };

    const server = createMcpServer();
    await server.connect(transport);
  } catch (error) {
    console.error("Error handling /sse:", error);
    if (!res.headersSent) {
      res.status(500).json({ error: "Internal server error" });
    }
  }
});

app.post("/messages", async (req, res) => {
  try {
    const sessionId = req.query.sessionId;
    const transport = transports[sessionId];

    if (!transport || !(transport instanceof SSEServerTransport)) {
      res.status(400).json({ error: "Invalid or missing session" });
      return;
    }

    await transport.handlePostMessage(req, res);
  } catch (error) {
    console.error("Error handling /messages:", error);
    if (!res.headersSent) {
      res.status(500).json({ error: "Internal server error" });
    }
  }
});

// Start the server
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Seedance 2.0 MCP Server running on http://0.0.0.0:${PORT}`);
  console.log(`  - Streamable HTTP: http://0.0.0.0:${PORT}/mcp`);
  console.log(`  - SSE (legacy):    http://0.0.0.0:${PORT}/sse`);
  console.log(`  - Health check:    http://0.0.0.0:${PORT}/health`);
});
