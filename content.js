function extractGitHubData() {
  const url = window.location.href;
  const urlObj = new URL(url);
  const pathParts = urlObj.pathname.split('/').filter(Boolean);

  let owner = null;
  let repo = null;

  if (pathParts.length >= 2) {
    owner = pathParts[0];
    repo = pathParts[1];
  }

  // Very basic branch extraction, defaults to 'main'
  let branch = 'main';
  if (pathParts[2] === 'tree' && pathParts[3]) {
    branch = pathParts[3];
  } else if (pathParts[2] === 'pull' || pathParts[2] === 'commit') {
    // If in PR or commit view, we might just assume we are syncing against the repo default
  }

  return { owner, repo, branch, url };
}

function injectUI() {
  if (document.getElementById('diff-monitor-widget')) return;

  const { owner, repo } = extractGitHubData();
  if (!owner || !repo) return;

  const widget = document.createElement('div');
  widget.id = 'diff-monitor-widget';
  widget.style.cssText = `
    position: fixed;
    bottom: 20px;
    right: 20px;
    background-color: #0d1117;
    border: 1px solid #30363d;
    border-radius: 6px;
    padding: 12px;
    z-index: 999999;
    box-shadow: 0 4px 12px rgba(0,0,0,0.5);
    color: #c9d1d9;
    font-family: -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;
    width: 250px;
  `;

  widget.innerHTML = `
    <div style="font-weight: 600; margin-bottom: 8px; font-size: 14px;">Diff Monitor</div>
    <div style="font-size: 12px; color: #8b949e; margin-bottom: 12px;">${owner}/${repo}</div>
    <div style="display: flex; flex-direction: column; gap: 8px;">
      <button id="dm-sync-btn" style="background-color: #21262d; color: #c9d1d9; border: 1px solid #30363d; padding: 5px 12px; border-radius: 4px; cursor: pointer; font-size: 12px;">Sync Local State</button>
      <button id="dm-check-btn" style="background-color: #238636; color: #ffffff; border: 1px solid #2ea043; padding: 5px 12px; border-radius: 4px; cursor: pointer; font-size: 12px;">Check Incoming Changes</button>
    </div>
    <div id="dm-status" style="margin-top: 10px; font-size: 12px; color: #8b949e; max-height: 200px; overflow-y: auto;"></div>
  `;

  document.body.appendChild(widget);

  document.getElementById('dm-sync-btn').addEventListener('click', handleSync);
  document.getElementById('dm-check-btn').addEventListener('click', handleCheck);
}

function setStatus(msg, isError = false) {
  const statusEl = document.getElementById('dm-status');
  if (statusEl) {
    statusEl.innerHTML = typeof msg === 'string' ? msg : JSON.stringify(msg, null, 2);
    statusEl.style.color = isError ? '#f85149' : '#8b949e';
  }
}

async function handleSync() {
  const { owner, repo, branch } = extractGitHubData();
  setStatus('Syncing...');
  
  chrome.runtime.sendMessage({ action: 'syncState', data: { owner, repo, branch } }, (response) => {
    if (chrome.runtime.lastError) {
      setStatus('Error: ' + chrome.runtime.lastError.message, true);
    } else if (response && response.success) {
      setStatus(`Synced to HEAD: ${response.state.last_pulled_sha.substring(0,7)}`);
    } else {
      setStatus(response?.error || 'Unknown error syncing', true);
    }
  });
}

async function handleCheck() {
  const { owner, repo } = extractGitHubData();
  setStatus('Checking for incoming changes...');
  
  chrome.runtime.sendMessage({ action: 'checkDiff', data: { owner, repo } }, (response) => {
    if (chrome.runtime.lastError) {
      setStatus('Error: ' + chrome.runtime.lastError.message, true);
      return;
    }
    
    if (response && response.success) {
      if (response.data.status === 'up_to_date') {
        setStatus('✅ Up to date! No new commits.');
      } else if (response.data.status === 'diff_found') {
        setStatus(`<div style="color: #ff7b72; font-weight: bold; margin-bottom: 5px;">⚠️ Diff Detected!</div><div style="white-space: pre-wrap;">${response.data.analysis}</div>`);
      }
    } else {
      setStatus(response?.error || 'Unknown error checking diff', true);
    }
  });
}

// Observe DOM changes in case of SPA navigation on GitHub
const observer = new MutationObserver(() => {
  injectUI();
});
observer.observe(document.body, { childList: true, subtree: true });

injectUI();

// Listen for messages from popup if it wants to ask us for data
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "getGitHubData") {
    sendResponse(extractGitHubData());
  }
});
