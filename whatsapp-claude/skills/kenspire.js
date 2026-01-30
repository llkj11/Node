/**
 * Kenspire Image Generation Skill
 *
 * Generates images using Kenny's Kenspire API server
 * Supports multiple AI models for image and video generation
 */

const axios = require('axios');
const fs = require('fs');
const path = require('path');

const KENSPIRE_API = 'http://localhost:8001';

// Load auth token
function getAuthToken() {
  try {
    const authPath = path.join('/home/kj/servers/ImageGen/auth/pin.json');
    const authData = JSON.parse(fs.readFileSync(authPath, 'utf8'));
    return authData.token;
  } catch (error) {
    console.warn('Warning: Could not load auth token:', error.message);
    return null;
  }
}

// Available image models
const IMAGE_MODELS = {
  'gemini-3-pro': 'gemini-3-pro-image-preview',
  'gemini-flash': 'gemini-2.5-flash-image',
  'dalle4': 'dalle4',
  'flux': 'flux',
  'recraft': 'recraft',
  'ideogram': 'ideogram',
  'imagen-3': 'imagen-3',
  'imagen-4': 'imagen-4',
  'imagen-4-ultra': 'imagen-4-ultra',
  'gpt-image-1.5': 'gpt-image-1.5',
  'gpt-image-1': 'gpt-image-1',
  'seedream': 'seedream-4.5',
};

// Available video models
const VIDEO_MODELS = {
  'sora-2': 'sora-2',
  'veo-3': 'video_veo_3_fast',
  'wan-t2v': 'wan-video/wan-2.2-t2v-fast',
  'wan-i2v': 'wan-video/wan-2.2-i2v-fast',
  'seedance': 'bytedance/seedance-1-pro',
};

/**
 * Generate an image using Kenspire API
 *
 * @param {string} prompt - The image prompt
 * @param {string} model - Model to use (default: gemini-3-pro)
 * @param {object} options - Additional generation options
 * @returns {Promise<string>} - Path to generated image
 */
async function generateImage(prompt, model = 'gemini-3-pro', options = {}) {
  try {
    const modelName = IMAGE_MODELS[model] || IMAGE_MODELS['gemini-3-pro'];

    const authToken = getAuthToken();
    const headers = {
      'Content-Type': 'application/json'
    };
    if (authToken) {
      headers['X-Auth-Token'] = authToken;
    }

    // Start generation
    const generateResponse = await axios.post(`${KENSPIRE_API}/generate`, {
      type: 'image',
      model: modelName,
      parameters: {
        prompt,
        aspect_ratio: options.aspect_ratio || '1:1',
        ...options
      }
    }, { headers });

    const taskId = generateResponse.data.task_id;

    // Poll for completion
    let attempts = 0;
    const maxAttempts = 60; // 60 seconds max wait

    while (attempts < maxAttempts) {
      await new Promise(resolve => setTimeout(resolve, 1000)); // Wait 1 second

      const statusResponse = await axios.get(`${KENSPIRE_API}/status/${taskId}`, { headers });
      const status = statusResponse.data.status;

      if (status === 'SUCCESS') {
        const imageUrl = statusResponse.data.result.url;
        // Convert URL to local path
        const imagePath = imageUrl.replace('/generated_images/', '/home/kj/servers/ImageGen/generated_images/');
        return imagePath;
      } else if (status === 'FAILURE') {
        throw new Error(`Generation failed: ${statusResponse.data.error || 'Unknown error'}`);
      }

      attempts++;
    }

    throw new Error('Generation timed out after 60 seconds');

  } catch (error) {
    throw new Error(`Kenspire generation failed: ${error.message}`);
  }
}

/**
 * Generate a video using Kenspire API
 *
 * @param {string} prompt - The video prompt
 * @param {string} model - Model to use (default: sora-2)
 * @param {object} options - Additional generation options
 * @returns {Promise<string>} - Path to generated video
 */
async function generateVideo(prompt, model = 'sora-2', options = {}) {
  try {
    const modelName = VIDEO_MODELS[model] || VIDEO_MODELS['sora-2'];

    const authToken = getAuthToken();
    const headers = {
      'Content-Type': 'application/json'
    };
    if (authToken) {
      headers['X-Auth-Token'] = authToken;
    }

    // Start generation
    const generateResponse = await axios.post(`${KENSPIRE_API}/generate`, {
      type: 'video',
      model: modelName,
      parameters: {
        prompt,
        duration: options.duration || 5,
        aspect_ratio: options.aspect_ratio || '16:9',
        ...options
      }
    }, { headers });

    const taskId = generateResponse.data.task_id;

    // Poll for completion (videos take longer)
    let attempts = 0;
    const maxAttempts = 180; // 3 minutes max wait

    while (attempts < maxAttempts) {
      await new Promise(resolve => setTimeout(resolve, 1000));

      const statusResponse = await axios.get(`${KENSPIRE_API}/status/${taskId}`, { headers });
      const status = statusResponse.data.status;

      if (status === 'SUCCESS') {
        const videoUrl = statusResponse.data.result.url;
        const videoPath = videoUrl.replace('/generated_media/', '/home/kj/servers/ImageGen/generated_media/');
        return videoPath;
      } else if (status === 'FAILURE') {
        throw new Error(`Generation failed: ${statusResponse.data.error || 'Unknown error'}`);
      }

      attempts++;
    }

    throw new Error('Video generation timed out after 3 minutes');

  } catch (error) {
    throw new Error(`Kenspire video generation failed: ${error.message}`);
  }
}

/**
 * List available models
 */
function listModels() {
  return {
    image: Object.keys(IMAGE_MODELS),
    video: Object.keys(VIDEO_MODELS)
  };
}

module.exports = {
  generateImage,
  generateVideo,
  listModels,
  IMAGE_MODELS,
  VIDEO_MODELS
};
