/* legacy-stubs.js — 旧功能删除后的兼容桩（P1 临时层，后续可删）
   作用：被删模块的全局名仍存在，但方法全部返回安全默认值；
   只保证未清理干净的旧调用不抛 ReferenceError，不提供任何旧功能。 */
(function () {
  'use strict';
  function makeStub(name, methods, constants) {
    if (window[name]) return;
    var o = {};
    (methods || []).forEach(function (m) {
      o[m] = function () {
        if (/^(is|has|needs|requests|told|can|should|visibleAfterStrip)/.test(m)) return false;
        if (/^(list|find|detect|explicit|frames|projectStages|speakerPool|foreignLinks|parseVideoAll|parseCast|parseDraw|parseAssemble|parseImageSize|parseAll|parse)/.test(m)) return [];
        if (/^(parseJson|recall|recallBeliefs|ensure|fromMemory|validate|normalize)/.test(m)) return { ok: false, clean: '', header: '', items: [], beliefs: [], errors: [], text: '' };
        if (/^(estYuan|yuanFor|imageYuan|count)/.test(m)) return 0;
        return '';
      };
    });
    Object.keys(constants || {}).forEach(function (k) { o[k] = constants[k]; });
    window[name] = o;
  }

  makeStub('Orchestrate', ['projectStages','runProjectTask','isTaskInstruction','isStopOnly','focusLine','buildCueLine','discussionContext','detectFollowupTargets','isSkipReply','parseStance','parseQuietCommand','isLockedSpeakMode','speakerPool','needsSafetyBreak','isScribe','explicitMentions','toldToShutUp','requestsSilence','runDialogue','migrateDiscussionSettings'], { DISCUSS_MAX_ROUNDS: 50, MAX_EXTRA_TURNS: 0 });
  makeStub('LeadTeam', ['reconcileLoadedGroups','pauseBoard','stopBoard','upsertBoard','matchCancelBoard','matchResumeBoard','resumeBoard'], {});
  makeStub('LeadTeamUI', ['refresh','init'], {});
  makeStub('ArtKit', ['render','init'], {});
  makeStub('RepairKit', ['PROPOSE_PROMPT','INSTRUCTIONS'], {});
  makeStub('RepairUI', ['cardHtml','promptFor','cueLine','extract','afterReply','refreshEngineerSelect','bindSettings','init'], {});
  makeStub('ComputerUI', ['renderConfirmNote','renderRollbackNote','promptHint','loop','visibleAfterStrip','stripProtocol','isBusy','stop','bindSettings','init'], {});
  makeStub('WebIntent', ['detect','parse'], {});
  makeStub('BeliefKit', ['recall','recallBeliefs','parseBeliefProposals','stripBeliefProposals','ensure','addBeliefProposals','fromMemory'], { RECALL_HEADER: '' });
  makeStub('BeliefUI', ['open','bind'], {});
  makeStub('HrKit', ['scoreBoard','applyFeedback'], {});
  makeStub('HrUI', ['bind'], {});
  window.OrgKit = { ORG_VERSION: 0, mergeMembers: function (preset, custom) { var out = [], seen = {}; (preset || []).concat(custom || []).forEach(function (a) { if (!a || !a.id || seen[a.id]) return; seen[a.id] = 1; out.push(a); }); return out; }, migrate: function () { return false; }, roleLabel: function (ai) { if (!ai) return ''; var t = String(ai.title || '').trim(), d = String(ai.dept || '').trim(); return [t, d].filter(Boolean).filter(function (v, i, arr) { return arr.indexOf(v) === i; }).join(' · '); }, identityLines: function (ai) { if (!ai) return []; var t = String(ai.title || '').trim(), d = String(ai.dept || '').trim(), r = String(ai.reportsTo || '').trim(); if (!t && !d) return []; var parts = [t, d ? '部门 ' + d : ''].filter(Boolean); return ['岗位：' + parts.join('，') + (r ? '；向' + r + '汇报' : '')]; } };
  makeStub('AtMeKit', ['sync','count','markRead','oldest','highlightMe'], {});
  makeStub('MentionKit', ['highlightHtml','userAsked','canEdit','checkName','pushHistory','localAvatarSvg','undo','findMentions','parseSelfEdit'], {});
  window.GoneAiNotice = window.GoneAiNotice || function () { return ''; };
  window.GoneAiNotice.lookupName = function () { return ''; };
  window.GoneAiNotice.resolve = function () { return {}; };
  window.GoneAiNotice.show = function () {};
  if (window.BeliefKit) window.BeliefKit.pendingProposals = function () { return []; };

  // memory-diary 被删：MemoryKit 的日记/长期印象扩展方法补空实现（UI tab 保留但为空）
  if (window.MemoryKit) {
    var mm = window.MemoryKit;
    ['addDiary','deleteDiary','updateDiary','addImpression','updateImpression','deleteImpression','listDiaries','listImpressions','renderDiaries','renderImpressions','diaryList','impressionList'].forEach(function (k) {
      if (typeof mm[k] !== 'function') mm[k] = function () { if (/^list|^render/.test(k)) return []; if (/^delete/.test(k)) return true; return { ok: true, added: 1, id: '', item: null }; };
    });
  }

  // 隐藏旧功能入口（已删除模块的按钮）
  try {
    var css2 = '#btnTasks,#btnAtMe,#repairBackupsBtn,#computerLogBtn,#taskOpenBgSettings,#btnArt,#btnVideo,#btnDraw,#btnBelief,#btnDiary,#btnInvite,#btnSpend{display:none!important}';
    var st2 = document.createElement('style'); st2.textContent = css2; document.head.appendChild(st2);
  } catch (_) {}
  // 隐藏旧设置行/入口（只针对已确认的旧控件 id）
  try {
    var css = '.st-row:has(#cfgDiscussRounds),.st-row:has(#cfgVideoBudget),.st-row:has(#cfgSpend),.st-row:has(#cfgCaptureQuality),.st-row:has(#cfgComputerEnabled),.st-row:has(#cfgRepair){display:none!important}';
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  } catch (_) {}
  // 文本渲染类：必须原样透传，否则消息气泡会空
  if (window.MentionKit) { window.MentionKit.highlightHtml = function (h) { return h; }; window.MentionKit.parseSelfEdit = function () { return { clean: arguments[0] || '', rename: '', avatar: '' }; }; }
  if (window.AtMeKit) { window.AtMeKit.highlightMe = function (h) { return h; }; }
  if (window.ArtKit) { window.ArtKit.render = function (h) { return String(h == null ? '' : h).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }; }

  // 回复链路必须原样透传/返回对象，空字符串会被当成失败
  if (window.ComputerUI) {
    window.ComputerUI.loop = function (opts) { return opts && opts.result !== undefined ? opts.result : { ok: true, content: '' }; };
    window.ComputerUI.visibleAfterStrip = function (t) { return t == null ? '' : String(t); };
    window.ComputerUI.stripProtocol = function (t) { return t == null ? '' : String(t); };
  }
  if (window.RepairUI) {
    window.RepairUI.extract = function (group, ai, msg, text) { return text == null ? '' : String(text); };
  }
  if (window.Orchestrate) {
    window.Orchestrate.parseStance = function (t) { return { clean: t == null ? '' : String(t), stance: null }; };
    window.Orchestrate.parseQuietCommand = function () { return null; };
  }
  

  window.LEGACY_STUBS = true;
})();
