const fs = require('fs');
const path = require('path');

const STORAGE_FILE = path.join(__dirname, 'tracked_repos.json');

function loadStorage() {
  if (fs.existsSync(STORAGE_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(STORAGE_FILE, 'utf8'));
    } catch (e) {
      console.error('Failed to parse tracked_repos.json:', e);
    }
  }
  return {};
}

function saveStorage(data) {
  fs.writeFileSync(STORAGE_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function getRepoState(owner, repo) {
  const data = loadStorage();
  const key = `${owner}/${repo}`;
  return data[key] || null;
}

function saveRepoState(owner, repo, state) {
  const data = loadStorage();
  const key = `${owner}/${repo}`;
  
  data[key] = {
    ...data[key],
    ...state,
    last_checked: new Date().toISOString()
  };
  
  saveStorage(data);
  return data[key];
}

module.exports = {
  getRepoState,
  saveRepoState
};
