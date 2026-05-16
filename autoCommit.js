/**
 * Auto-commit & Auto-pull for ASDEF Personal Bot
 */

const { exec } = require('child_process');
const path = require('path');
const fs = require('fs');

const PROJECT_DIR = __dirname;

/**
 * Auto-commit changes to GitHub
 * @param {string} message - Commit message
 * @param {Array} files - Files to commit (optional)
 */
function autoCommit(message, files = null) {
  return new Promise((resolve, reject) => {
    const gitDir = path.join(PROJECT_DIR, '.git');
    
    if (!fs.existsSync(gitDir)) {
      console.log('No git repository found');
      resolve(false);
      return;
    }
    
    let cmd = 'git add .';
    if (files && files.length > 0) {
      cmd = 'git add ' + files.join(' ');
    }
    
    exec(cmd, { cwd: PROJECT_DIR }, (addErr, addStdout, addStderr) => {
      if (addErr) {
        console.log('Git add error:', addErr.message);
        resolve(false);
        return;
      }
      
      const commitMsg = message || `Update: ${new Date().toISOString()}`;
      exec(`git commit -m "${commitMsg}"`, { cwd: PROJECT_DIR }, (commitErr, commitStdout, commitStderr) => {
        if (commitErr) {
          if (commitErr.message.includes('nothing to commit')) {
            console.log('No changes to commit');
            resolve(false);
            return;
          }
          console.log('Git commit error:', commitErr.message);
          resolve(false);
          return;
        }
        
        console.log('Committed:', commitStdout.trim());
        
        exec('git push origin main', { cwd: PROJECT_DIR }, (pushErr, pushStdout, pushStderr) => {
          if (pushErr) {
            console.log('Git push error:', pushErr.message);
            resolve(false);
            return;
          }
          
          console.log('Pushed to GitHub');
          resolve(true);
        });
      });
    });
  });
}

/**
 * Auto-pull from GitHub
 * @param {Function} callback - Callback after pull (restart bot)
 */
function autoPull(callback) {
  return new Promise((resolve, reject) => {
    const gitDir = path.join(PROJECT_DIR, '.git');
    
    if (!fs.existsSync(gitDir)) {
      resolve(false);
      return;
    }
    
    exec('git fetch origin', { cwd: PROJECT_DIR }, (fetchErr, fetchStdout, fetchStderr) => {
      if (fetchErr) {
        console.log('Git fetch error:', fetchErr.message);
        resolve(false);
        return;
      }
      
      exec('git status -sb', { cwd: PROJECT_DIR }, (statusErr, statusStdout, statusStderr) => {
        if (statusErr || !statusStdout.includes('[behind')) {
          console.log('No updates available');
          resolve(false);
          return;
        }
        
        console.log('Updates available, pulling...');
        
        exec('git pull origin main', { cwd: PROJECT_DIR }, (pullErr, pullStdout, pullStderr) => {
          if (pullErr) {
            console.log('Git pull error:', pullErr.message);
            resolve(false);
            return;
          }
          
          console.log('Pulled updates:', pullStdout.trim());
          
          if (callback) {
            callback();
          }
          
          resolve(true);
        });
      });
    });
  });
}

/**
 * Check for updates (non-blocking)
 */
function checkForUpdates() {
  const gitDir = path.join(PROJECT_DIR, '.git');
  
  if (!fs.existsSync(gitDir)) return Promise.resolve(false);
  
  return new Promise((resolve) => {
    exec('git fetch origin', { cwd: PROJECT_DIR }, (fetchErr) => {
      if (fetchErr) {
        resolve(false);
        return;
      }
      
      exec('git status -sb', { cwd: PROJECT_DIR }, (statusErr, statusStdout) => {
        if (statusErr || !statusStdout.includes('[behind')) {
          resolve(false);
          return;
        }
        
        console.log('📥 Updates available from GitHub!');
        resolve(true);
      });
    });
  });
}

module.exports = { autoCommit, autoPull, checkForUpdates };