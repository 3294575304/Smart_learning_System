// 只检查实际渲染的标签文本、选中状态和键盘焦点，不依赖内层标签及属性顺序。
export function renderedTabs(markup: string) {
  return [...markup.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gu)]
    .filter(([, attributes]) => /\brole="tab"/u.test(attributes))
    .map(([, attributes, body]) => ({
      text: body.replace(/<[^>]*>/gu, "").replace(/\s+/gu, ""),
      selected: /\baria-selected="true"/u.test(attributes),
      focusable: /\btabindex="0"/iu.test(attributes),
    }));
}
