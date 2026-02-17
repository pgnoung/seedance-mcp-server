# Seedance 2.0 MCP Server for Manus

This is a custom Model Context Protocol (MCP) server that allows you to use **Seedance 2.0** (ByteDance's AI video generation model) directly within Manus. It connects to the **xskill.ai (SuTui AI)** API to provide powerful text-to-video, image-to-video, and multimodal video generation capabilities.

**Model ID:** `st-ai/super-seed2`

## Features

*   **Text-to-Video:** Generate videos from a simple text prompt.
*   **Image-to-Video:** Create animations from a single starting image, or a transition between a start and end image.
*   **Multimodal Input:** Combine text, images, videos, and audio to create complex scenes with precise control.
*   **Direct Manus Integration:** Works as a standard MCP server that you can connect to your Manus agent.

## Prerequisites

1.  **Node.js:** You need Node.js (version 18 or higher) and npm installed on the machine where you will run this server.
2.  **xskill.ai API Key:** You must have an API key from [xskill.ai (SuTui AI)](https://www.xskill.ai/).

## Installation

1.  **Download the Server Files:**
    Download and unzip the `seedance-mcp-server.zip` archive.

2.  **Install Dependencies:**
    Open your terminal, navigate into the `seedance-mcp-server` directory, and run:

    ```bash
    npm install
    ```

## Configuration

Before running the server, you must set your xskill.ai API key as an environment variable named `XSKILL_API_KEY`.

**On macOS or Linux:**

```bash
export XSKILL_API_KEY="sk-your-xskill-api-key"
```

**On Windows (Command Prompt):**

```bash
set XSKILL_API_KEY=sk-your-xskill-api-key
```

**On Windows (PowerShell):**

```powershell
$env:XSKILL_API_KEY="sk-your-xskill-api-key"
```

> **Important:** Replace `sk-your-xskill-api-key` with your actual API key from xskill.ai.

## Running the Server

Once configured, you can start the MCP server by running the following command in the `seedance-mcp-server` directory:

```bash
node index.js
```

You should see the message: `Seedance 2.0 MCP Server running on stdio`

This means the server is running and waiting for a connection from an MCP client like Manus.

## Connecting to Manus

1.  **Start the MCP Server:** Make sure the server is running on your local machine or a server.
2.  **Add Custom MCP Server in Manus:**
    *   Go to your Manus settings.
    *   Find the "MCP Connectors" or "Custom Servers" section.
    *   Add a new custom server with the following command:

        ```
        /path/to/your/seedance-mcp-server/index.js
        ```

        (You need to provide the full, absolute path to the `index.js` file on your system).
3.  **Set Environment Variable for Manus:** Ensure the `XSKILL_API_KEY` environment variable is set in the environment where your Manus agent is running.

## Available Tools

This MCP server provides the following tools to your Manus agent:

### 1. `seedance_text_to_video`

Generate a video from a text prompt.

**Parameters:**

*   `prompt` (string, required): A detailed description of the video.
*   `duration` (number, optional): Video duration in seconds (4-15). Default: 5.
*   `ratio` (string, optional): Aspect ratio (e.g., "16:9", "1:1"). Default: "16:9".
*   `speed_mode` (string, optional): 'fast' or 'standard'. Default: 'fast'.
*   `wait_for_result` (boolean, optional): Wait for completion. Default: true.

### 2. `seedance_image_to_video`

Generate a video from one or two images.

**Parameters:**

*   `prompt` (string, required): Description of the desired motion.
*   `first_frame_url` (string, required): URL of the starting image.
*   `last_frame_url` (string, optional): URL of the ending image.
*   `duration`, `ratio`, `speed_mode`, `wait_for_result`: Same as above.

### 3. `seedance_multimodal_video`

Generate a video using a mix of text, images, videos, and audio.

**Parameters:**

*   `prompt` (string, required): Prompt with `@` references, e.g., `@image_file_1 character dances like in @video_file_1`.
*   `image_urls` (array of strings, optional): URLs for images. Referenced as `@image_file_1`, `@image_file_2`, etc.
*   `video_urls` (array of strings, optional): URLs for videos. Referenced as `@video_file_1`, etc.
*   `audio_urls` (array of strings, optional): URLs for audio. Referenced as `@audio_file_1`, etc.
*   `duration`, `ratio`, `speed_mode`, `wait_for_result`: Same as above.

### 4. `query_seedance_task`

Check the status of a video generation task.

**Parameters:**

*   `task_id` (string, required): The ID of the task you want to check.
