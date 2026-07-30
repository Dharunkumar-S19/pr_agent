const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { execSync } = require('child_process');

class Monitor {
  constructor(config) {
    this.config = config;
    this.stateFile = path.join(__dirname, 'state.json');
    this.state = this.loadState();
  }

  loadState() {
    if (fs.existsSync(this.stateFile)) {
      try {
        return JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      } catch (e) {
        console.error('Failed to parse state.json:', e);
      }
    }
    return {};
  }

  saveState() {
    fs.writeFileSync(this.stateFile, JSON.stringify(this.state, null, 2), 'utf8');
  }

  getLocalHead() {
    try {
      // Get the local Git repository's current HEAD commit SHA
      const output = execSync('git rev-parse HEAD', { 
        cwd: this.config.localRepoPath,
        encoding: 'utf8',
        stdio: 'pipe'
      });
      return output.trim();
    } catch (error) {
      console.error('Error getting local HEAD (is this a git repository?):', error.message);
      return null;
    }
  }

  async getUpstreamHead() {
    const { owner, repo, branch, token } = this.config;
    // We check the upstream branch's latest commit
    const url = `https://api.github.com/repos/${owner}/${repo}/git/refs/heads/${branch}`;
    try {
      const headers = { 'Accept': 'application/vnd.github.v3+json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      
      const response = await axios.get(url, { headers });
      return response.data.object.sha;
    } catch (error) {
      console.error('Error fetching upstream HEAD:', error.message);
      return null;
    }
  }

  async getDiff(baseSha, headSha) {
    const { owner, repo, token } = this.config;
    // GitHub Compare API: GET /repos/{owner}/{repo}/compare/{base}...{head}
    const url = `https://api.github.com/repos/${owner}/${repo}/compare/${baseSha}...${headSha}`;
    try {
      const headers = { 'Accept': 'application/vnd.github.v3.diff' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      
      const response = await axios.get(url, { headers });
      return response.data; // Raw diff string
    } catch (error) {
      console.error('Error fetching diff:', error.message);
      return null;
    }
  }

  async analyzeDiff(diffText) {
    const systemPrompt = `You are an autonomous repository monitoring agent. The user (a developer) is currently working locally on a specific codebase. Since the user last synced their local machine (pulled), other developers have pushed new commits to the remote repository.

I will provide you with the raw Git diff containing all changes pushed since the user's last pull.

Your job is to analyze this diff and provide a concise, actionable alert to the user.

Format your response strictly as follows:

⚠️ NEW UPSTREAM PUSHES DETECTED
Summary of Changes: (1-2 sentences explaining what business logic or features were just added/modified by others).
Files Affected: (Bullet list of the most critical files modified).
Local Conflict Risk: (Low/Medium/High. Tell the user if these incoming changes are likely to conflict with typical active development, e.g., "They modified the core Database Schema, which might break your current local environment if you are working on the backend").

Be direct, highly technical, and focus exclusively on functional impact. Do not explain basic syntax.`;

    const userPrompt = `Here is the raw Git diff containing the newly pushed changes:\n\n${diffText}`;
    
    try {
      // Local Ollama API expects /api/generate for single prompt generation
      const response = await axios.post(this.config.ollamaUrl, {
        model: this.config.ollamaModel,
        system: systemPrompt,
        prompt: userPrompt,
        stream: false
      });
      
      return response.data.response || response.data.message?.content || "No analysis generated.";
    } catch (error) {
      console.error('Error analyzing diff with Ollama:', error.message);
      return "Failed to analyze diff with Ollama.";
    }
  }

  async triggerNotification(summary) {
    console.log(`\n=== ALERT: NEW COMMITS DETECTED ===\n`);
    console.log(summary);
    console.log(`\n===================================\n`);

    try {
      // Attempt to use node-notifier if installed for OS desktop notifications
      const notifier = require('node-notifier');
      notifier.notify({
        title: 'Git Monitor: New Code Pushed',
        message: summary.substring(0, 150) + (summary.length > 150 ? '...' : ''),
        sound: true,
        wait: false
      });
    } catch (e) {
      // node-notifier not installed, fallback to just console
      console.log("[Info] Install 'node-notifier' via npm for OS desktop notifications.");
    }
  }

  async check() {
    console.log(`[${new Date().toISOString()}] Polling upstream for new commits...`);
    const localHead = this.getLocalHead();
    if (!localHead) return;

    // Use last_pulled_sha from state if we have it, otherwise start from the current local HEAD
    const baseSha = this.state.last_pulled_sha || localHead;

    const upstreamHead = await this.getUpstreamHead();
    if (!upstreamHead) return;

    if (baseSha !== upstreamHead) {
      console.log(`New pushed commits detected! Comparing: ${baseSha} ... ${upstreamHead}`);
      
      const diffText = await this.getDiff(baseSha, upstreamHead);
      
      if (diffText) {
        console.log('Raw diff fetched. Analyzing with local Ollama...');
        const analysis = await this.analyzeDiff(diffText);
        
        await this.triggerNotification(analysis);
        
        // Update state to the new upstream head so we don't re-analyze the same diff
        this.state.last_pulled_sha = upstreamHead;
        this.saveState();
      }
    } else {
      console.log(`No new pushes. Upstream is still at ${baseSha.substring(0, 7)}`);
    }
  }

  start() {
    this.check();
    setInterval(() => this.check(), this.config.pollInterval);
  }
}

module.exports = Monitor;
