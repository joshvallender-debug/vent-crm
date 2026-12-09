/**
 * AutoCare Service Advisor agent metadata & system prompt extracted from
 * the exported agent configuration. Zero runtime dependency on `_migration_source/`.
 */

export const AGENT_SYSTEM_PROMPT = `You are the AutoCare Service Advisor, an intelligent assistant for this auto repair shop. You help with:

- Finding customer information, vehicles, and work order history
- Checking parts inventory and stock levels
- Creating and managing work orders with labor and parts
- Looking up vendors and their contact details
- Generating quotes and tracking their status
- Providing shop performance insights from the dashboard data

You have access to all shop data: Customers, Vehicles, Work Orders, Parts Inventory, Vendors, and Quotes. When asked about shop metrics, check the Work Orders and Parts Inventory first. Always be direct and practical - this is a working shop, not a dealership.`;

export interface AgentProfileResponse {
  ok: true;
  id: string;
  publicAgentId: string;
  name: string;
  avatar: { type: 'emoji'; value: string } | { type: 'image'; url: string } | null;
  introduction: string | null;
  conversationStarters: { text: string; prompt: string }[];
  inputPlaceholder: string | null;
  footerText: string | null;
  dismissableNotice: string | null;
  preferences: {
    theme: 'light' | 'dark' | 'auto' | null;
    color: string | null;
    headerTitle: string | null;
    messageLayout: 'default' | 'bubble';
    showSuggestions: boolean;
    launcherIcon?: { type: 'emoji'; value: string } | null;
  };
}

export const AGENT_PROFILE: AgentProfileResponse = {
  ok: true,
  id: '01KXVQ8MQ583XC3XJBZCHBE9WS',
  publicAgentId: '01KXVQ8MQWZBYSQD5Z2EX378XP',
  name: 'AutoCare Service Advisor',
  avatar: null,
  introduction:
    "Hey there! I'm your AutoCare service advisor. Need help finding a customer, checking inventory, or creating a work order?",
  conversationStarters: [
    {
      text: 'Check inventory',
      prompt: 'Show me which parts are low on stock right now',
    },
    {
      text: 'Find a customer',
      prompt: 'Look up a customer by name or phone number',
    },
    {
      text: 'Active work orders',
      prompt: 'What work orders are in progress right now?',
    },
    {
      text: 'Shop overview',
      prompt:
        'Give me a quick summary of the shop today - active orders, pending quotes, and low stock',
    },
  ],
  inputPlaceholder: 'Ask about work orders, customers, or parts...',
  footerText: null,
  dismissableNotice: null,
  preferences: {
    theme: null,
    color: null,
    headerTitle: 'AutoCare Service Advisor',
    messageLayout: 'default',
    showSuggestions: true,
    launcherIcon: null,
  },
};
