(function(){
  const A = window.AIGC;
function bindEvents() {
  bindMemoryBook();
  bindRulesPage();
  bindArchiveUi();
  bindEvidenceUi();
  bindButlerBar();
  if (window.ContextMeter) { const b=$('#btnContextMeter'), p=$('#contextMeterPop'); if(b&&p) ContextMeter.bind(b,p); }
  if (window.LibraryUI) LibraryUI.bind();
  if (window.HrUI) HrUI.bind({ getState: () => state, persist });
  if (window.BeliefUI) BeliefUI.bind({ getState: () => state, persist, getAi, getGroup, allAis });
  if (window.HeartbeatUI) HeartbeatUI.bind({ getState: () => state, persist, getAi }); // V1.2 第5步：心跳（默认关）+ 用量看板
  if (window.ShelfUI) ShelfUI.bind({ getState: () => state, persist, getAi, getGroup, renderMemoryBook: () => { try { renderMemoryBook(); } catch (_) {} } });
  if (window.LeadTeamUI) LeadTeamUI.init({ group: () => getGroup(state.data.activeGroupId), ai: getAi, save: persist, onBoardAction: (g, b, kind, result) => { noteBoardAction(g, b, kind, result); persist(); try { render(); } catch (_) {} } });
  ArtKit.init();
  $('#btnHistory').onclick=openFindChat;
  const quietClear = $('#quietBarClear');
  if (quietClear) quietClear.onclick = clearQuiet;
  const rounds = $('#cfgDiscussRounds');
  if (rounds) {
    rounds.value = String(discussMaxRounds());
    rounds.onchange = () => {
      const n = Math.max(1, Math.min(50, parseInt(rounds.value, 10) || 50));
      state.data.discussMaxRounds = n;
      state.data.discussRoundsUserSet = true;
      state.data.discussionSettingsVersion = 2;
      rounds.value = String(n);
      persist();
    };
  }
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const panel = btn.dataset.panel;
      if (panel === 'settings') showSettings();
      else if (panel === 'contacts') showContacts();
      else showChats();
    });
  });
  bindPeopleUi();
  if (window.ContactsUI && typeof ContactsUI.bind === 'function') ContactsUI.bind();
  $('#btnNewGroup').onclick = openNewGroupDialog;
  $('#ngCancel').onclick = () => $('#newGroupDialog').close();
  $('#newGroupForm').onsubmit = createGroup;
  $('#btnNewAi').onclick = openNewAiDialog;
  $('#aiCancel').onclick = () => $('#newAiDialog').close();
  $('#newAiForm').onsubmit = createAi;
  $('#btnSend').onclick = sendMessage;
  const btnStop=$('#btnStopTurn');
  if(btnStop)btnStop.onclick=()=>{const g=getGroup(state.data.activeGroupId);if(!g)return;if(!isThisGroupSending(g.id))return;abortGroupTurn(g,'平停止');syncSendButton();};
  const newHint=$('#newMsgHint');
  if(newHint)newHint.onclick=()=>{state.forceScrollBottom=true;scrollMessagesToBottom();};
  bindMentionPicker();
  if (window.RepairUI) RepairUI.bindSettings();
  if (window.ComputerUI) ComputerUI.bindSettings();
  ['cfgAiSelfEdit','cfgAiAvatarGen'].forEach(id=>{const el=$('#'+id);if(el)el.onchange=()=>{const se=selfEditSettings();se.enabled=$('#cfgAiSelfEdit').checked;se.imageGen=$('#cfgAiAvatarGen').checked;persist();};});
  const growInput = () => {
    const el = $('#inputBox');
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 120) + 'px';
  };
  $('#inputBox').addEventListener('input', () => {
    syncSendButton();
    growInput();
    scheduleContextMeter();
  });
  $('#inputBox').addEventListener('compositionend', () => {
    syncSendButton();
    growInput();
  });
  $('#inputBox').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const group = getGroup(state.data.activeGroupId);
      if (group && state.pendingQuoteByGroup[group.id]) {
        e.preventDefault();
        clearPendingQuote(group.id);
      }
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  const messageList = $('#messageList');
  if (messageList) {
    messageList.addEventListener('scroll',()=>{const Kit=window.ComposerKit;if(!Kit)return;const g=getGroup(state.data.activeGroupId);if(!g)return;state.scrollByGroup=state.scrollByGroup||{};const pinned=Kit.isPinnedToBottom(messageList);state.scrollByGroup[g.id]={top:messageList.scrollTop,pinned:pinned};if(pinned)hideNewMsgHint();});
  messageList.addEventListener('contextmenu',e=>{if(window.getSelection().toString().trim())return;const row=e.target.closest('.msg-row.me');if(!row)return;e.preventDefault();row.classList.add('show-private-action');row.querySelector('.privacy-btn')?.focus();});
    messageList.addEventListener('click', (e) => {
      const privateBtn=e.target.closest('[data-private-msg]');if(privateBtn){e.preventDefault();toggleMessagePrivate(privateBtn.dataset.privateMsg);return;}
      const toggle = e.target.closest('.detail-toggle');
      if (toggle) {
        e.preventDefault();
        const bubble = toggle.closest('.bubble');
        const detail = bubble && bubble.querySelector('.bubble-detail');
        if (!detail) return;
        const open = detail.hasAttribute('hidden');
        if (open) {
          detail.removeAttribute('hidden');
          toggle.setAttribute('aria-expanded', 'true');
          toggle.textContent = '收起';
        } else {
          detail.setAttribute('hidden', '');
          toggle.setAttribute('aria-expanded', 'false');
          toggle.textContent = '展开详情';
        }
        return;
      }
      const vb = e.target.closest('[data-vid-act]');
      const rp = e.target.closest('.rp-btn');
      if (rp) {
        e.preventDefault();
        if (rp.dataset.dpAct) onDutyProposalAction(rp.dataset.msgId, rp.dataset.dpAct);
        else onRuleProposalAction(rp.dataset.msgId, rp.dataset.rpAct);
        return;
      }
      const qJump = e.target.closest('[data-quote-jump], button.quote-block, .quote-block');
      if (qJump) {
        e.preventDefault();
        const row = qJump.closest('.msg-row');
        const g = getGroup(state.data.activeGroupId);
        const srcMsg = g && row && (g.messages || []).find((m) => m.id === row.dataset.msgId);
        const q = srcMsg && srcMsg.quote ? srcMsg.quote : { messageId: qJump.dataset.quoteMsgId || '' };
        jumpToQuotedMessage(q);
        return;
      }
      const butlerBtn = e.target.closest('[data-butler-act]');
      if (butlerBtn) {
        e.preventDefault();
        const row = butlerBtn.closest('.msg-row');
        const id = butlerBtn.dataset.msgId || (row && row.dataset.msgId);
        if (id) onButlerAction(id, butlerBtn.dataset.butlerAct);
        return;
      }
      const copyBtn = e.target.closest('.copy-btn');
      if (copyBtn) {
        e.preventDefault();
        const row = copyBtn.closest('.msg-row');
        const g = getGroup(state.data.activeGroupId);
        const m = g && row && (g.messages || []).find((x) => x.id === copyBtn.dataset.copyMsg);
        if (!m || !window.api || !window.api.copyText) return;
        window.api.copyText(String(m.content || '')).then(() => {
          copyBtn.textContent = '已复制';
          setTimeout(() => { copyBtn.textContent = '复制'; }, 1200);
        }).catch(() => {});
        return;
      }
      const btn = e.target.closest('.quote-btn');
      if (!btn) return;
      e.preventDefault();
      startQuote(btn.dataset.msgId);
    });
  }
  const speakerBox = $('#speakerAvatars');
  if (speakerBox) {
    speakerBox.addEventListener('click', (e) => {
      if(e.target.closest('[data-open-ai]'))return;
      const btn = e.target.closest('.speaker-avatar');
      if (!btn) return;
      toggleSpeaker(btn.dataset.aiId);
    });
  }
  const quoteMain = $('#quoteBarMain');
  if (quoteMain) {
    quoteMain.addEventListener('click', () => {
      const group = getGroup(state.data.activeGroupId);
      const q = group ? state.pendingQuoteByGroup[group.id] : null;
      if (q) jumpToQuotedMessage(q);
    });
  }
  const quoteClose = $('#quoteBarClose');
  if (quoteClose) {
    quoteClose.addEventListener('click', () => {
      const group = getGroup(state.data.activeGroupId);
      if (group) clearPendingQuote(group.id);
      const input = $('#inputBox');
      if (input) input.focus();
    });
  }
  $('#searchInput').oninput = renderSessions;
  $('#btnSaveCfg').onclick = saveSettings;
  $('#btnOpenKeyHelp').onclick = () => {
    window.api.openExternal('https://platform.deepseek.com/api_keys');
  };
  const more = $('#btnMore');
  if (more) more.onclick = toggleGroupPanel;
  const closePanel = $('#btnClosePanel');
  if (closePanel) closePanel.onclick = () => closeGroupPanel();
  const saveName = $('#btnSaveGroupName');
  if (saveName) saveName.onclick = saveGroupName;
  const addM = $('#btnAddMember');
  if (addM) addM.onclick = () => openPickMembers('add');
  const remM = $('#btnRemoveMember');
  if (remM) remM.onclick = () => openPickMembers('remove');
  const pickCancel = $('#pickMembersCancel');
  if (pickCancel) pickCancel.onclick = () => $('#pickMembersDialog').close();
  const pickForm = $('#pickMembersForm');
  if (pickForm) pickForm.onsubmit = applyPickMembers;
  const findBtn = $('#btnFindChat');
  if (findBtn) findBtn.onclick = openFindChat;
  const findClose = $('#findChatClose');
  if (findClose) findClose.onclick = () => $('#findChatDialog').close();
  const clearBtn = $('#btnClearChat');
  if (clearBtn) clearBtn.onclick = clearChatHistory;
  const leaveBtn = $('#btnLeaveGroup');
  if (leaveBtn) leaveBtn.onclick = () => leaveOrDeleteSession();
  bindSessionDeletion();
}

function render() {
  syncTypingHint();
  renderSessions();
  renderMessages();
  renderInboxBanner();
  renderQuoteBar();
  renderPendingFiles();
  renderSpeakerBar();
  renderQuietBar();
  if (typeof renderButlerBar === 'function') renderButlerBar();
  if (state.panelOpen) renderGroupPanel();
  else closeGroupPanel(false);
  refreshContextMeter();
}
  A.features.events = { bindEvents, render };
})();
