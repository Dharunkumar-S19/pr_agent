document.addEventListener('DOMContentLoaded', async () => {
  const repoInfo = document.getElementById('repo-info');
  const btnSync = document.getElementById('btn-sync');
  const btnCheck = document.getElementById('btn-check');
  const statusDiv = document.getElementById('status');

  let currentRepoData = null;

  function setStatus(msg, type = 'info') {
    statusDiv.innerHTML = typeof msg === 'string' ? msg : JSON.stringify(msg, null, 2);
    statusDiv.className = 'status';
    if (type === 'error') statusDiv.classList.add('error');
    if (type === 'success') statusDiv.classList.add('success');
  }

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab.url.includes('github.com')) {
      setStatus('Please navigate to a GitHub repository.', 'error');
      return;
    }

    chrome.tabs.sendMessage(tab.id, { action: "getGitHubData" }, (response) => {
      if (chrome.runtime.lastError || !response || !response.owner || !response.repo) {
         setStatus('Could not identify repository on this page.', 'error');
         return;
      }
      
      currentRepoData = response;
      repoInfo.textContent = `Tracking: ${response.owner}/${response.repo}`;
      btnSync.disabled = false;
      btnCheck.disabled = false;
    });
  } catch (err) {
    setStatus(err.message, 'error');
  }

  btnSync.addEventListener('click', () => {
    setStatus('Syncing with backend...');
    btnSync.disabled = true;
    chrome.runtime.sendMessage({ action: 'syncState', data: currentRepoData }, (response) => {
      btnSync.disabled = false;
      if (chrome.runtime.lastError) {
        setStatus('Extension Error: ' + chrome.runtime.lastError.message, 'error');
      } else if (response && response.success) {
        setStatus(`Synced HEAD: ${response.state.last_pulled_sha.substring(0,7)}`, 'success');
      } else {
        setStatus(response?.error || 'Unknown error syncing', 'error');
      }
    });
  });

  btnCheck.addEventListener('click', () => {
    setStatus('Checking for diffs...');
    btnCheck.disabled = true;
    chrome.runtime.sendMessage({ action: 'checkDiff', data: currentRepoData }, (response) => {
      btnCheck.disabled = false;
      if (chrome.runtime.lastError) {
        setStatus('Extension Error: ' + chrome.runtime.lastError.message, 'error');
      } else if (response && response.success) {
        if (response.data.status === 'up_to_date') {
          setStatus('✅ Up to date! No new commits.', 'success');
        } else if (response.data.status === 'diff_found') {
          setStatus(`⚠️ Diff Detected!\n\n${response.data.analysis}`, 'error'); // Using error class just for red color alert
        }
      } else {
        setStatus(response?.error || 'Unknown error checking diff', 'error');
      }
    });
  });
});
