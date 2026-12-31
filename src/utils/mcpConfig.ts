/** Nội dung để copy khi nối FW.Op với một Agent */
export interface McpLaunch {
  command: string;
  script: string;
}

export const MCP_NAME = "fwop";

const entry = ({ command, script }: McpLaunch) => ({ command, args: [script] });

export function mcpJson(launch: McpLaunch): string {
  return JSON.stringify({ mcpServers: { [MCP_NAME]: entry(launch) } }, null, 2);
}

export function mcpPrompt(launch: McpLaunch): string {
  return `Hãy cài MCP server "${MCP_NAME}" của app FW.Op cho tôi, ở cấp người dùng (dùng được trong mọi dự án). Cấu hình:

"${MCP_NAME}": ${JSON.stringify(entry(launch))}

Giữ nguyên các MCP server khác đang có. Cài xong, nhắc tôi khởi động lại phiên chat để nhận kết nối. Sau đó gọi lệnh get_status của ${MCP_NAME} để kiểm tra.`;
}

/** Lệnh dán vào Terminal. Dấu nháy kép dùng được cho cả cmd, PowerShell và bash. */
export function mcpCommands({ command, script }: McpLaunch): { agent: string; line: string }[] {
  return [
    { agent: "Claude Code", line: `claude mcp add --scope user ${MCP_NAME} -- "${command}" "${script}"` },
    { agent: "Codex", line: `codex mcp add ${MCP_NAME} -- "${command}" "${script}"` },
  ];
}
