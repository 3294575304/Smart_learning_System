/**
 * `crypto.randomUUID` 只在安全上下文（HTTPS 或 localhost）暴露。
 * 用 `http://<公网IP>:<port>` 直接访问部署实例时浏览器会隐藏该方法，
 * 客户端组件调用它会抛 TypeError，再被 `void execute(...)` 吞掉，
 * 表现为"点了按钮毫无反应"（发布作业、保存草稿、开始作答等都走这条路径）。
 *
 * 这里在页面加载前补一个基于 `getRandomValues` 的等价实现
 * （`getRandomValues` 在非安全上下文仍然可用），
 * 让实例在没有 HTTPS 之前也能生成幂等键；正式环境仍应配置 HTTPS。
 */
export const CRYPTO_UUID_INIT =
  'try{var c=window.crypto;if(c&&typeof c.randomUUID!=="function"){var f=function(){var b=new Uint8Array(16),i;if(typeof c.getRandomValues==="function")c.getRandomValues(b);else for(i=0;i<16;i++)b[i]=Math.floor(Math.random()*256);b[6]=b[6]&15|64;b[8]=b[8]&63|128;var s="";for(i=0;i<16;i++)s+=(b[i]+256).toString(16).slice(1);return s.slice(0,8)+"-"+s.slice(8,12)+"-"+s.slice(12,16)+"-"+s.slice(16,20)+"-"+s.slice(20)};Object.defineProperty(c,"randomUUID",{configurable:true,writable:true,value:f})}}catch(e){}';
