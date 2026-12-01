import { useState } from 'react';
import { router } from 'expo-router';
import { useAuth } from '../auth/AuthProvider';
import { AppButton, useToast } from './ui';
import { createConversationRequest } from '../services/communication/communicationService';

export default function MessageInteractionButton({
  contextType,
  contextId,
  title = 'Message',
  variant = 'outline',
}) {
  const { session } = useAuth();
  const { showToast } = useToast();
  const [opening, setOpening] = useState(false);

  const openConversation = async () => {
    if (opening) return;
    setOpening(true);
    try {
      const response = await createConversationRequest(session, contextType, contextId);
      const conversationId = response?.conversation?.id;
      if (!conversationId) throw new Error('Conversation could not be opened.');
      router.push(`/conversation/${encodeURIComponent(conversationId)}`);
    } catch (error) {
      showToast(error?.message || 'Could not open this conversation.', 'error');
    } finally {
      setOpening(false);
    }
  };

  return (
    <AppButton
      icon="message-outline"
      loading={opening}
      onPress={openConversation}
      size="sm"
      title={title}
      variant={variant}
    />
  );
}
