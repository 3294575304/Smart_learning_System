import type {KeyboardEvent} from "react";

// Manual activation: arrows move focus, Enter/Space activate the focused button.
export function moveTabFocus(event:KeyboardEvent<HTMLElement>){
 if(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented || event.nativeEvent.isComposing)return;
 if(!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return;
 const group=event.currentTarget;
 const tabs=Array.from(group.querySelectorAll<HTMLButtonElement>('button[role="tab"]:not(:disabled):not([aria-disabled="true"])')).filter(tab=>tab.closest('[role="tablist"]')===group && !tab.closest('[hidden],[inert]'));
 const index=tabs.findIndex(tab=>tab===event.target);
 if(index<0)return;
 const next=event.key==="Home"?0:event.key==="End"?tabs.length-1:(index+(event.key==="ArrowRight"?1:-1)+tabs.length)%tabs.length;
 event.preventDefault();
 tabs[next]?.focus();
}
