// Quest Master — Frontend App
(function() {
    'use strict';

    // State
    let ws = null;
    let selectedPlatform = 'both';
    let profiles = [];
    let isRunning = false;
    let startTime = null;
    let runtimeInterval = null;

    // DOM Elements
    const $targetUrl = document.getElementById('target-url');
    const $btnClearUrl = document.getElementById('btn-clear-url');
    const $btnStart = document.getElementById('btn-start');
    const $btnStop = document.getElementById('btn-stop');
    const $btnRefresh = document.getElementById('btn-refresh');
    const $btnClearLog = document.getElementById('btn-clear-log');
    const $btnSelectAll = document.getElementById('btn-select-all');
    const $btnDeselectAll = document.getElementById('btn-deselect-all');
    const $profileSearch = document.getElementById('profile-search');
    const $profilesList = document.getElementById('profiles-list');
    const $logContainer = document.getElementById('log-container');
    const $statProfiles = document.getElementById('stat-profiles');
    const $statCompleted = document.getElementById('stat-completed');
    const $statRuntime = document.getElementById('stat-runtime');
    const $statStatus = document.getElementById('stat-status');
    const $selectedCount = document.getElementById('selected-count');
    const $connectionStatus = document.getElementById('connection-status');
    const platformBtns = document.querySelectorAll('.platform-btn');

    // ===== WEBSOCKET =====
    function connectWebSocket() {
        const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${protocol}//${location.host}`);

        ws.onopen = () => {
            updateConnectionStatus('connected');
        };

        ws.onclose = () => {
            updateConnectionStatus('disconnected');
            setTimeout(connectWebSocket, 3000);
        };

        ws.onerror = () => {
            updateConnectionStatus('disconnected');
        };

        ws.onmessage = (event) => {
            const data = JSON.parse(event.data);
            handleWSMessage(data);
        };
    }

    function handleWSMessage(msg) {
        switch (msg.type) {
            case 'log':
                addLogEntry(msg);
                break;
            case 'status':
                updateRunningStatus(msg.data);
                break;
        }
    }

    function updateConnectionStatus(status) {
        const dot = $connectionStatus.querySelector('.status-dot');
        const text = $connectionStatus.querySelector('.status-text');
        
        dot.className = 'status-dot ' + status;
        text.textContent = status === 'connected' ? 'Connected' : 
                           status === 'disconnected' ? 'Disconnected' : 'Connecting...';
    }

    // ===== PROFILES =====
    async function loadProfiles() {
        $profilesList.innerHTML = '<div class="loading-placeholder"><div class="spinner"></div><p>Detecting profiles...</p></div>';
        
        try {
            const res = await fetch('/api/profiles');
            const data = await res.json();
            profiles = (data.profiles || []).map(p => ({ ...p, selected: p.enabled }));
            renderProfiles();
            updateSelectedCount();
            $statProfiles.textContent = profiles.length;
        } catch (e) {
            $profilesList.innerHTML = '<div class="loading-placeholder"><p>❌ Failed to detect profiles</p></div>';
        }
    }

    function renderProfiles(filter = '') {
        const filtered = filter 
            ? profiles.filter(p => (p.name || p.id).toLowerCase().includes(filter.toLowerCase()))
            : profiles;

        if (filtered.length === 0) {
            $profilesList.innerHTML = '<div class="loading-placeholder"><p>No profiles found</p></div>';
            return;
        }

        $profilesList.innerHTML = filtered.map((p, i) => {
            const safeId = p.id.replace(/\s/g, '-');
            const displayName = p.name || p.id;
            const initial = displayName.charAt(0).toUpperCase();
            const num = profiles.indexOf(p) + 1;
            
            return `
            <div class="profile-card ${p.selected ? 'selected' : ''}" 
                 id="profile-${safeId}" 
                 data-profile-id="${p.id}"
                 onclick="window.toggleProfileSelect('${p.id}')">
                <div class="profile-info">
                    <div class="profile-checkbox">${p.selected ? '☑' : '☐'}</div>
                    <div class="profile-avatar">${initial}</div>
                    <div class="profile-details">
                        <h4>#${num} — ${escapeHtml(displayName)}</h4>
                        <span>${p.id}</span>
                    </div>
                </div>
                <div class="profile-actions">
                    <span class="profile-status idle" id="pstatus-${safeId}">Idle</span>
                </div>
            </div>
            `;
        }).join('');
    }

    window.toggleProfileSelect = function(profileId) {
        const profile = profiles.find(p => p.id === profileId);
        if (profile) {
            profile.selected = !profile.selected;
            profile.enabled = profile.selected;
            renderProfiles($profileSearch.value);
            updateSelectedCount();
            // Sync to server
            fetch(`/api/profiles/${encodeURIComponent(profileId)}/toggle`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ enabled: profile.selected })
            }).catch(() => {});
        }
    };

    function updateSelectedCount() {
        const selected = profiles.filter(p => p.selected).length;
        $selectedCount.textContent = `${selected} / ${profiles.length} selected`;
    }

    // Select All / Deselect All
    $btnSelectAll.addEventListener('click', () => {
        profiles.forEach(p => { p.selected = true; p.enabled = true; });
        renderProfiles($profileSearch.value);
        updateSelectedCount();
    });

    $btnDeselectAll.addEventListener('click', () => {
        profiles.forEach(p => { p.selected = false; p.enabled = false; });
        renderProfiles($profileSearch.value);
        updateSelectedCount();
    });

    // Search
    $profileSearch.addEventListener('input', () => {
        renderProfiles($profileSearch.value);
    });

    // ===== LOG =====
    function addLogEntry(msg) {
        const entry = document.createElement('div');
        entry.className = `log-entry log-${msg.level || 'info'}`;
        entry.innerHTML = `
            <span class="log-time">${msg.timestamp || msg.data?.timestamp || '--:--:--'}</span>
            <span class="log-profile">${escapeHtml(msg.profile || msg.data?.profile || 'system')}</span>
            <span class="log-message">${escapeHtml(msg.message || msg.data?.message || '')}</span>
        `;
        $logContainer.appendChild(entry);
        
        // Auto-scroll
        $logContainer.scrollTop = $logContainer.scrollHeight;

        // Keep last 500 entries
        while ($logContainer.children.length > 500) {
            $logContainer.removeChild($logContainer.firstChild);
        }
    }

    // ===== CONTROLS =====
    async function startAutomation() {
        const targetUrl = $targetUrl.value.trim();
        const selectedProfiles = profiles.filter(p => p.selected);
        const profileIds = selectedProfiles.map(p => p.id);

        if (profileIds.length === 0) {
            addLogEntry({ level: 'error', message: 'No profiles selected! Click on profiles to select them.', profile: 'system', timestamp: new Date().toLocaleTimeString() });
            return;
        }

        // Auto-detect platform from URL
        let platform = selectedPlatform;
        if (targetUrl) {
            if (targetUrl.includes('zealy.io')) platform = 'zealy';
            else if (targetUrl.includes('galxe.com')) platform = 'galxe';
        }

        try {
            const res = await fetch('/api/start', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    platform,
                    targetUrl,
                    profileIds
                })
            });
            const data = await res.json();
            
            if (data.success) {
                setRunning(true);
                addLogEntry({ level: 'success', message: `Started! Platform: ${platform} | Profiles: ${profileIds.length} | URL: ${targetUrl || 'Auto'}`, profile: 'system', timestamp: new Date().toLocaleTimeString() });
            } else {
                addLogEntry({ level: 'error', message: data.message, profile: 'system', timestamp: new Date().toLocaleTimeString() });
            }
        } catch (e) {
            addLogEntry({ level: 'error', message: 'Failed to start: ' + e.message, profile: 'system', timestamp: new Date().toLocaleTimeString() });
        }
    }

    async function stopAutomation() {
        try {
            await fetch('/api/stop', { method: 'POST' });
            addLogEntry({ level: 'warning', message: 'Stop requested...', profile: 'system', timestamp: new Date().toLocaleTimeString() });
        } catch (e) { }
    }

    function setRunning(running) {
        isRunning = running;
        $btnStart.disabled = running;
        $btnStop.disabled = !running;
        $statStatus.textContent = running ? 'Running' : 'Idle';

        if (running) {
            startTime = Date.now();
            runtimeInterval = setInterval(updateRuntime, 1000);
            $btnStart.innerHTML = '<span class="btn-icon-text">⏳</span> Running...';
        } else {
            clearInterval(runtimeInterval);
            $btnStart.innerHTML = '<span class="btn-icon-text">🚀</span> Start All Profiles';
        }
    }

    function updateRunningStatus(data) {
        if (data.isRunning !== undefined) {
            setRunning(data.isRunning);
        }
        if (data.stats) {
            $statCompleted.textContent = data.stats.completedTasks || 0;
            if (data.stats.currentProfile) {
                $statStatus.textContent = data.stats.currentProfile;
                
                // Update profile cards
                profiles.forEach(p => {
                    const el = document.getElementById(`pstatus-${p.id.replace(/\s/g, '-')}`);
                    const card = document.getElementById(`profile-${p.id.replace(/\s/g, '-')}`);
                    if (el && card) {
                        if (p.name === data.stats.currentProfile || p.id === data.stats.currentProfile) {
                            el.className = 'profile-status running';
                            el.textContent = '🔄 Running';
                            card.className = 'profile-card running';
                        }
                    }
                });
            }
        }
    }

    function updateRuntime() {
        if (!startTime) return;
        const elapsed = Math.floor((Date.now() - startTime) / 1000);
        const mins = Math.floor(elapsed / 60).toString().padStart(2, '0');
        const secs = (elapsed % 60).toString().padStart(2, '0');
        $statRuntime.textContent = `${mins}:${secs}`;
    }

    // ===== PLATFORM SELECTION =====
    platformBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            platformBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            selectedPlatform = btn.dataset.platform;
        });
    });

    // Auto-detect platform from URL input
    $targetUrl.addEventListener('input', () => {
        const url = $targetUrl.value.trim();
        if (url.includes('zealy.io')) {
            platformBtns.forEach(b => b.classList.remove('active'));
            document.getElementById('platform-zealy').classList.add('active');
            selectedPlatform = 'zealy';
        } else if (url.includes('galxe.com')) {
            platformBtns.forEach(b => b.classList.remove('active'));
            document.getElementById('platform-galxe').classList.add('active');
            selectedPlatform = 'galxe';
        }
    });

    // ===== EVENT LISTENERS =====
    $btnStart.addEventListener('click', startAutomation);
    $btnStop.addEventListener('click', stopAutomation);
    $btnRefresh.addEventListener('click', loadProfiles);
    $btnClearUrl.addEventListener('click', () => { $targetUrl.value = ''; });
    $btnClearLog.addEventListener('click', () => {
        $logContainer.innerHTML = '';
        addLogEntry({ level: 'info', message: 'Log cleared', profile: 'system', timestamp: new Date().toLocaleTimeString() });
    });

    // ===== HELPERS =====
    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    // ===== INIT =====
    connectWebSocket();
    loadProfiles();

    // Load stats
    fetch('/api/stats').then(r => r.json()).then(data => {
        $statCompleted.textContent = data.totalCompleted || 0;
    }).catch(() => {});

})();
