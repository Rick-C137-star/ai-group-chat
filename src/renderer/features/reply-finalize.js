(function(){
  const A = window.AIGC;
async function finalizeReply(ctx) {
  const { group, ai, msg, result, cue, userText, messages } = ctx;
  // 模块9：先拆隐藏立场标记（界面不显示，给程序判断分歧用）
  let rawReply = result.content || '';
  if (window.Orchestrate && Orchestrate.parseStance) {
    const ps = Orchestrate.parseStance(rawReply);
    rawReply = ps.clean;
    if (ps.stance) msg.stance = ps.stance;
  }
  if (cue && cue.round) msg.discussRound = cue.round;
  let finalText = window.MemoryKit ? MemoryKit.stripHidden(rawReply).clean : rawReply;
  if (window.ComputerUI && ComputerUI.visibleAfterStrip) finalText = ComputerUI.visibleAfterStrip(finalText);
  else if (window.ComputerUI && ComputerUI.stripProtocol) finalText = ComputerUI.stripProtocol(finalText);
  // R9b：美工生图（两段式回交；只给 artist）
  if (window.MediaKit && MediaKit.availableFor(ai)) {
    const md = MediaKit.parse(finalText);
    if (md && md.prompt) {
      finalText = md.clean;
      const mediaCtl = (cue && cue.abortCtl) || (state.activeTurn && state.activeTurn.groupId === group.id && state.activeTurn.ctl) || null;
      if (mediaCtl && mediaCtl.aborted) {
        msg.drawError = '已取消，没有发出生图请求。';
      } else {
        const mainPrev = state.maintenance;
        state.maintenance = true;
        try {
          const mr = await MediaKit.generate(ai, md);
          if (mr && mr.ok) {
            msg.attachments = [mr.item];
            const toolText = '【工具结果·生图】成功：' + ((mr.item && mr.item.name) || '已生成') + '；尺寸：' + (mr.width || 1024) + 'x' + (mr.height || 1024) + '；模型：' + (mr.model || '') + '；画面描述：' + md.prompt;
            const secondMessages = messages.concat([
              { role: 'assistant', content: (md.clean && md.clean !== '（正在生图…）') ? md.clean : (result.content || '') },
              { role: 'user', content: toolText + '\n（请基于以上工具结果回复老板刚才这句：' + userText + '）' }
            ]);
            let second = null;
            try {
              second = await Promise.race([
                chatWithAbort(withVision({ messages: secondMessages, temperature: 0.4, aiId: ai.id }, group), mediaCtl, group),
                new Promise((resolve) => setTimeout(() => resolve({ ok: false, error: '第二趟回复超时（45秒）' }), 45000)),
                mediaCtl ? mediaCtl.promise.then(() => ({ ok: false, aborted: true })) : new Promise(() => {})
              ]);
            } catch (e) { second = { ok: false, error: String((e && e.message) || e) }; }
            if (second && second.ok && second.content) {
              finalText = MediaKit.strip(second.content) || second.content;
              if (MediaKit.parse(second.content)) {
                group.messages.push({ id: uid(), role: 'system-note', content: '程序：本轮生图工具已执行一次，不再执行新的生图标记。', ts: now() });
              }
            } else if (second && (second.aborted || /超时/.test(String(second.error || '')))) {
              msg.drawError = second.error || '第二趟没有完成';
            }
          } else {
            msg.drawError = (mr && mr.error) || '生图失败';
          }
        } finally { state.maintenance = mainPrev; }
      }
    }
  }
  // R9c：本地剪辑（v0，两段式回交；只给 artist）
  if (window.MediaKit && MediaKit.availableFor(ai)) {
    const ed = MediaKit.parseEdit(finalText);
    if (ed && (ed.plan || ed.error)) {
      if (ed.clean) finalText = ed.clean;
      if (ed.error) { msg.editError = ed.error; }
      else if (ed.plan) {
        const editCtl = (cue && cue.abortCtl) || (state.activeTurn && state.activeTurn.groupId === group.id && state.activeTurn.ctl) || null;
        if (editCtl && editCtl.aborted) { msg.editError = '已取消，没有开始剪辑。'; }
        else {
          const editPrev = state.maintenance;
          state.maintenance = true;
          try {
            const er = await Promise.race([
              window.api.mediaEdit({ aiId: ai.id, plan: ed.plan }),
              editCtl ? editCtl.promise.then(() => ({ ok: false, aborted: true })) : new Promise(() => {})
            ]);
            if (er && er.aborted) {
              try { await window.api.mediaEditCancel({ aiId: ai.id }); } catch (_) {}
              msg.editError = '已取消。';
            } else if (er && er.ok) {
              msg.attachments = [er.item];
              const toolText = '【工具结果·剪辑】成功：' + ((er.item && er.item.name) || '成片') + '；时长：' + (er.seconds || '?') + ' 秒；方向：' + (er.orientation || '?') + '；分辨率：' + (er.width || '?') + 'x' + (er.height || '?') + '；字幕：' + (er.subtitles || 0) + ' 条；音频：' + (er.audio ? '保留原声' : '静音') + '；转场：' + (er.transition || 'none') + '；归一：' + (er.normalize || 'off') + '；分段：' + JSON.stringify(er.segments || []) + '；输出：' + (er.output || '');
              const secondMessages = messages.concat([
                { role: 'assistant', content: (ed.clean && ed.clean !== '（正在剪辑…）') ? ed.clean : (result.content || '') },
                { role: 'user', content: toolText + '\n（请基于以上工具结果回复老板刚才这句：' + userText + '）' }
              ]);
              let second = null;
              try {
                second = await Promise.race([
                  chatWithAbort(withVision({ messages: secondMessages, temperature: 0.4, aiId: ai.id }, group), editCtl, group),
                  new Promise((resolve) => setTimeout(() => resolve({ ok: false, error: '第二趟回复超时（45秒）' }), 45000)),
                  editCtl ? editCtl.promise.then(() => ({ ok: false, aborted: true })) : new Promise(() => {})
                ]);
              } catch (e) { second = { ok: false, error: String((e && e.message) || e) }; }
              if (second && second.ok && second.content) {
                finalText = MediaKit.strip(second.content) || second.content;
                if (MediaKit.parseEdit(second.content)) {
                  group.messages.push({ id: uid(), role: 'system-note', content: '程序：本轮剪辑工具已执行一次，不再执行新的剪辑标记。', ts: now() });
                }
              } else if (second && (second.aborted || /超时/.test(String(second.error || '')))) {
                msg.editError = second.error || '第二趟没有完成';
              }
            } else {
              msg.editError = (er && er.error) || '剪辑失败';
            }
          } finally { state.maintenance = editPrev; }
        }
      }
    }
  }
  // 模块22：拆出【改名:…】【换头像:…】，由程序检查后代为修改（职责不动）
  let selfEdit = null;
  if (window.MentionKit) { const se = MentionKit.parseSelfEdit(finalText); if (se.rename || se.avatar) { finalText = se.clean; selfEdit = se; } }
  // 模块23：修复提议 / 评审表态 / 工程师工具标记
  if (window.RepairUI) finalText = RepairUI.extract(group, ai, msg, finalText, cue);
  let draw = null;
  let deliver = null;
  if (window.DeliverKit) { const df = DeliverKit.parse(finalText); if (df.hadMarkup) { finalText = df.clean; deliver = df; } }
  let hardNotes = [];
  if (window.RulesKit) {
    // 模块8：拆出【提议改规则】→ 只做成卡片，等平点同意；AI 没有任何直接写规则的通道
    const pr = RulesKit.parseProposal(finalText);
    finalText = pr.clean;
    // 程序兜底：平没提规则、AI 也没被规则挡住时，不显示提议卡片（那是记忆，不是规则）
    if (pr.proposal && RulesKit.shouldShowProposal(userText, pr.clean)) {
      msg.ruleProposal = {
        id: uid(),
        op: pr.proposal.op,
        index: pr.proposal.index,
        text: pr.proposal.text,
        desc: RulesKit.describeProposal(pr.proposal, getRules()),
        status: 'pending'
      };
    }
    hardNotes = RulesKit.checkHard(finalText, getRules(),{online:!!msg.webSources?.length});
  }
  if (window.PeopleKit && PeopleKit.parseDutyProposal) {
    const dp = PeopleKit.parseDutyProposal(finalText);
    finalText = dp.clean;
    if (dp.proposal && dp.proposal.text) {
      msg.dutyProposal = { id: uid(), text: dp.proposal.text, status: 'pending' };
    }
  }
  if (cue && cue.reason === 'discuss' && window.ReplyFold && finalText) {
    finalText = ReplyFold.ensureDiscussionDetails(finalText, msg.stance);
  }
  if (cue && cue.reason === 'final' && cue.taskSummary && !briefMode) msg.unfold = true; // 纪要官的任务总结整条展开
  msg.content = finalText || (msg.ruleProposal ? '（提议改规则）' : msg.dutyProposal ? '（提议改职责）' : selfEdit ? '（我换个新形象）' : '（无内容返回）');
  msg.streaming = false;
  hardNotes.forEach((h) => {
    group.messages.push({ id: uid(), role: 'system-note', ruleCheck: h.check, forMsgId: msg.id, content: h.note, ts: now() });
  });
  touchGroup(group);
  persist();
  renderMessages();
  renderSessions();
  if (selfEdit) await applySelfEdit(group, ai, selfEdit, userText).catch(() => {});
  if (deliver) { await executeDeliver(group, ai, msg, deliver).catch(() => {}); }
  if (cue?.reason === 'project-stage' && cue.stage === 'accept' && group.project) { group.messages.push({ id: uid(), role: 'system-note', content: '这一轮项目做完了。你看过成片后，在群里说「请HR评估」，HR 再按实际交付给各岗位打分（制作过程中 HR 不插话）。', ts: now() }); persist(); renderMessages(); }
  if (window.RepairUI && msg.pendingRepair) await RepairUI.afterReply(group, ai, msg, cue).catch(() => {});
  // V1.2 第3步：按卡交了回复 → 记一次使用（结果待定）；审校明确说这套做法错了 → 记失败；AI 申请把自己验证过的技能交给全公司 → 进待确认
  if (finalText && !msg.error && window.ShelfKit && state.data.shelf) {
    try {
      if (msg.skillIds && msg.skillIds.length) ShelfKit.recordUse(state.data.shelf, msg.skillIds, { msgId: msg.id, groupId: group.id, turnId: msg.turnId || '', aiId: ai.id, aiName: ai.name });
      ShelfKit.judgeReview(state.data.shelf, { groupId: group.id, turnId: msg.turnId || '', aiId: ai.id, aiName: ai.name, text: finalText });
      const shs = ShelfKit.parseShareRequests(finalText);
      if (shs.length) {
        const cleanedSh = ShelfKit.stripShareRequests(finalText);
        msg.content = cleanedSh || msg.content;
        finalText = cleanedSh || finalText;
        shs.forEach((title) => {
          const k = ShelfKit.findOwnSkill(state.data.shelf, title, ai.id);
          const r = k ? ShelfKit.requestShare(state.data.shelf, k.id, ai.name) : { ok: false, error: '书架上没有它自己的「' + title + '」这张技能卡' };
          group.messages.push({ id: uid(), role: 'system-note', content: r.ok ? ai.name + ' 申请把「' + k.title + '」交给全公司共用，需要你同意后才生效。去「书架」里点「同意」即可。' : ai.name + ' 想把「' + title + '」交给全公司共用，没有提交：' + r.error + '。', ts: now() });
        });
        if (window.ShelfUI) ShelfUI.refreshPill();
      }
      persist();
      renderMessages();
    } catch (_) {}
  }
  // V1.2 第4步：AI 提议修正/记下看法 → 只进待确认，平同意才生效；以前的、放弃了的看法不当新看法再收
  if (finalText && !msg.error && window.BeliefKit) {
    try {
      const bps = BeliefKit.parseBeliefProposals(finalText);
      if (bps.length) {
        const cleanedB = BeliefKit.stripBeliefProposals(finalText);
        msg.content = cleanedB || msg.content;
        finalText = cleanedB || finalText;
        if (group.ephemeral || group.butlerScratch) bps = [];
        const bs = BeliefKit.ensure(state.data);
        const res = BeliefKit.addBeliefProposals(bs, bps, { aiId: ai.id, aiName: ai.name, privateOnly: group.kind === 'dm' || !![...(group.messages || [])].reverse().find((x) => x && x.role === 'user')?.privateOnly, conversationId: group.id });
        if (res.added.length) group.messages.push({ id: uid(), role: 'system-note', content: ai.name + ' 提议' + res.added.map((p) => p.kind === 'revise' ? '把「' + p.topic + '」的看法改成「' + p.text + '」' : '记下看法「' + p.text + '」').join('；') + '。需要你同意才生效，旧看法会留着。去「书架 → 看法」里点「同意」即可。', ts: now() });
        if (res.skipped.length) group.messages.push({ id: uid(), role: 'system-note', content: ai.name + ' 的看法提议没有放进待确认：' + res.skipped.map((x) => '「' + x.p.text + '」' + x.why).join('；') + '。', ts: now() });
        if (window.ShelfUI) ShelfUI.refreshPill();
        persist();
        renderMessages();
      }
    } catch (_) {}
  }
  if (finalText && window.MemoryKit && !isTurnAborted(group, cue) && !(cue && cue.abortCtl && cue.abortCtl.aborted)) {
    if (window.LibraryKit) {
      const props = LibraryKit.parseProposal(finalText);
      if (props.length) {
        const cleaned = LibraryKit.stripProposals(finalText);
        msg.content = cleaned || msg.content;
        finalText = cleaned || finalText;
        if (window.api.libraryPropose) {
          window.api.libraryPropose(props.map((p) => ({ title: p.title, url: p.url, proposalNote: p.fileHint || '', proposedBy: ai.name, conversationId: group.id, scope: 'shared' }))).catch(() => {});
        }
        group.messages.push({ id: uid(), role: 'system-note', content: ai.name + ' 建议把「' + props.map((p) => p.title).join('、') + '」收入资料库，需要你确认后才会保存。去资料库里点「收入」即可。', ts: now() });
        const pill = document.getElementById('libPill');
        if (pill) { pill.hidden = false; pill.textContent = '有资料待收入'; }
      }
    }
    if (window.ShelfKit) {
      const sps = ShelfKit.parseSkillProposals(finalText);
      if (sps.length) {
        const cleanedSk = ShelfKit.stripSkillProposals(finalText);
        if (cleanedSk !== finalText) {
          msg.content = cleanedSk || msg.content;
          finalText = cleanedSk || finalText;
          persist();
          renderMessages();
        }
      }
    }
  }
  return msg;
}

  A.features.replyFinalize = { finalizeReply };
})();
