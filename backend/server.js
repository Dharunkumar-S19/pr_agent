const express = require('express');
const cors = require('cors');
const axios = require('axios');
const { GoogleGenerativeAI } = require('@google/generative-ai');
require('dotenv').config();
const { getRepoState, saveRepoState } = require('./storage');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

// Helper to interact with GitHub API
const githubHeaders = { 'Accept': 'application/vnd.github.v3+json' };
if (GITHUB_TOKEN) githubHeaders['Authorization'] = `Bearer ${GITHUB_TOKEN}`;

// Endpoint to Sync Local State
app.post('/api/sync', async (req, res) => {
  const { owner, repo, branch, last_pulled_sha } = req.body;

  if (!owner || !repo) {
    return res.status(400).json({ error: 'Missing owner or repo' });
  }

  let finalSha = last_pulled_sha;
  const targetBranch = branch || 'main';

  if (!finalSha) {
    try {
      const url = `https://api.github.com/repos/${owner}/${repo}/git/refs/heads/${targetBranch}`;
      const branchRes = await axios.get(url, { headers: githubHeaders });
      finalSha = branchRes.data.object.sha;
    } catch (e) {
      console.error('Error fetching latest SHA for sync:', e.message);
      return res.status(500).json({ error: 'Failed to fetch upstream HEAD for sync.' });
    }
  }

  const newState = saveRepoState(owner, repo, {
    last_pulled_sha: finalSha,
    branch: targetBranch
  });

  return res.json({ success: true, state: newState });
});

// Endpoint to Check Diff
app.post('/api/check-diff', async (req, res) => {
  const { owner, repo } = req.body;

  if (!owner || !repo) {
    return res.status(400).json({ error: 'Missing owner or repo' });
  }

  const state = getRepoState(owner, repo);
  if (!state || !state.last_pulled_sha) {
    return res.status(404).json({ error: 'No synced state found for this repository. Please click "Sync Local State" first.' });
  }

  const branch = state.branch || 'main';
  const lastPulledSha = state.last_pulled_sha;

  try {
    // 1. Get current upstream HEAD
    const url = `https://api.github.com/repos/${owner}/${repo}/git/refs/heads/${branch}`;
    const branchRes = await axios.get(url, { headers: githubHeaders });
    const upstreamHeadSha = branchRes.data.object.sha;

    if (upstreamHeadSha === lastPulledSha) {
      return res.json({ status: 'up_to_date', message: 'No new commits since last pull.' });
    }

    // 2. Fetch raw diff
    const diffUrl = `https://api.github.com/repos/${owner}/${repo}/compare/${lastPulledSha}...${upstreamHeadSha}`;
    const diffRes = await axios.get(diffUrl, {
      headers: {
        ...githubHeaders,
        'Accept': 'application/vnd.github.v3.diff'
      }
    });
    const diffText = diffRes.data;

    // 3. Send to Google Gemini
    const systemInstruction = `You are an autonomous repository monitoring agent. The user (a developer) is currently working locally on a specific codebase. Since the user last synced their local machine (pulled), other developers have pushed new commits to the remote repository.

I will provide you with the raw Git diff containing all changes pushed since the user's last pull.

Your job is to analyze this diff and provide a concise, actionable alert to the user.

Format your response strictly as follows:

⚠️ NEW UPSTREAM PUSHES DETECTED
Summary of Changes: (1-2 sentences explaining what business logic or features were just added/modified by others).
Files Affected: (Bullet list of the most critical files modified).
Local Conflict Risk: (Low/Medium/High. Tell the user if these incoming changes are likely to conflict with typical active development, e.g., "They modified the core Database Schema, which might break your current local environment if you are working on the backend").

Be direct, highly technical, and focus exclusively on functional impact. Do not explain basic syntax.`;

    const userPrompt = `Here is the raw Git diff containing the newly pushed changes:\n\n${diffText}`;
    
    let analysis = "No analysis generated.";
    if (!GEMINI_API_KEY) {
      analysis = "Error: GEMINI_API_KEY is not set in backend/.env";
    } else {
      const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);
      const model = genAI.getGenerativeModel({
        model: GEMINI_MODEL,
        systemInstruction: systemInstruction
      });
      const result = await model.generateContent(userPrompt);
      analysis = result.response.text();
    }

    // Update state to reflect we checked up to this SHA? 
    // The prompt says "Saves current HEAD SHA as last_pulled_sha" explicitly in Sync Local State.
    // So we don't automatically update last_pulled_sha here, we just check what's new since they pulled.

    return res.json({
      status: 'diff_found',
      analysis,
      upstreamHeadSha,
      lastPulledSha
    });

  } catch (error) {
    console.error('Error in check-diff:', error.response?.data || error.message);
    return res.status(500).json({ error: 'Failed to process diff check', details: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`Autonomous Post-Pull Diff Monitor Backend (Gemini) listening on port ${PORT}`);
});
