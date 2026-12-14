/* CAS-19：按需注入交付/修软件/图表说明；以及合并后的诚实底线（只出现一次）。
   解析器仍始终有效；这里只决定要不要把说明文字塞进系统提示。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PromptIntent = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const HONESTY_LINE = '没有出处的事实不要写，拿不准就直说；没证据时不说「我记得」或「已完成」，也不要编造数据、测试或修复结果。';

  function contextText(userText, group, cue) {
    const parts = [String(userText || '')];
    if (cue && cue.reason) parts.push(String(cue.reason));
    const msgs = (group && group.messages) || [];
    const recent = msgs.filter(function (m) {
      return m && (m.role === 'user' || m.role === 'assistant') && !m.streaming && !m.error;
    }).slice(-8);
    for (let i = 0; i < recent.length; i++) parts.push(String(recent[i].content || ''));
    return parts.join('\n');
  }

  function wantsDeliver(text) {
    return /交付文件|【\/交付文件】|导出|下载(一份|成|为|文件|表格|文档)?|生成(一份)?(文档|文件|表格|excel|word|pdf|xlsx|csv|docx)|做成(一份)?(文档|表格|excel|文件|附件)|发(给)?我(一份|个)(文件|附件|表格|文档)|附件|excel|xlsx|\.csv|\.docx|\.pdf|word文档|保存为/i.test(String(text || ''));
  }

  function wantsRepair(text, cue) {
    if (cue && /^repair-/.test(String(cue.reason || ''))) return true;
    return /改进本软件|修复提议|【改代码|【修复提议】|本软件|这个软件|此软件|(程序|软件|代码|界面)(有|出现|出了|存在)?\s*(bug|问题|故障|缺陷|错误)|修(一修|一下|好)?(这个|一下)?(代码|程序|软件|bug)|改(一?下)?(这|本)(个)?(软件|程序|代码)|代码(里|中)?(有|写错|报错)|界面(坏了|卡住|错了|显示不)/i.test(String(text || ''));
  }

  function wantsChart(text) {
    return /思维导图|mermaid|图表格式|竖线表|markdown\s*表|(做|画|列|出|生成|写)(一[张个份]|下)?(表格|图表)|用表格|信息图|对照表/i.test(String(text || ''));
  }

  return {
    HONESTY_LINE: HONESTY_LINE,
    contextText: contextText,
    wantsDeliver: wantsDeliver,
    wantsRepair: wantsRepair,
    wantsChart: wantsChart
  };
});
