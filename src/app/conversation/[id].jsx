import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../auth/AuthProvider';
import useBackNavigation from '../../hooks/useBackNavigation';
import {
  AppButton,
  AppHeader,
  AppInput,
  AppPressable,
  AppText,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  useToast,
} from '../../components/ui';
import {
  getMessageAttachmentUrlRequest,
  getMessagesRequest,
  markConversationReadRequest,
  sendMessageRequest,
} from '../../services/communication/communicationService';
import {
  deletePendingUploadRequest,
  uploadResumeAttachmentRequest,
} from '../../services/profiles/roleProfileService';
import { pickDocuments, safeDisplayName } from '../../utils/documentPicker';
import { colors, radii, spacing } from '../../theme/tokens';

function createRequestKey() {
  return `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

function uploadRole(user) {
  const roles = Array.isArray(user?.capabilities) ? user.capabilities : [];
  const preferred = user?.selectedRole;
  if (['customer', 'professional', 'business', 'hiring'].includes(preferred) && roles.includes(preferred)) {
    return preferred;
  }
  return roles.find((role) => ['customer', 'professional', 'business', 'hiring'].includes(role)) || 'customer';
}

export default function ConversationScreen() {
  const params = useLocalSearchParams();
  const conversationId = Array.isArray(params.id) ? params.id[0] : params.id;
  const { session } = useAuth();
  const goBack = useBackNavigation('/messages');
  const { showToast } = useToast();
  const scrollRef = useRef(null);
  const lastMessageId = useRef(null);
  const pageRef = useRef(1);
  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [body, setBody] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [error, setError] = useState(null);

  const mergeMessages = (incoming, prepend = false) => {
    setMessages((current) => {
      const combined = prepend ? [...incoming, ...current] : [...current, ...incoming];
      const unique = new Map(combined.map((item) => [item.id, item]));
      return [...unique.values()].sort((first, second) =>
        new Date(first.createdAt) - new Date(second.createdAt)
      );
    });
    const newest = incoming[incoming.length - 1];
    if (newest && !prepend) lastMessageId.current = newest.id;
  };

  const loadMessages = useCallback(async (initial = false) => {
    if (!conversationId) return;
    try {
      let response;
      if (!initial && lastMessageId.current) {
        let afterId = lastMessageId.current;
        let incoming = [];
        do {
          response = await getMessagesRequest(session, conversationId, { afterId, limit: 50 });
          const batch = response.messages || [];
          incoming = incoming.concat(batch);
          if (batch.length) afterId = batch[batch.length - 1].id;
        } while (response.pagination?.hasMore && response.messages?.length);
        response = { ...response, messages: incoming };
      } else {
        response = await getMessagesRequest(session, conversationId, { page: 1, limit: 50 });
      }
      setConversation(response.conversation || null);
      if (initial) {
        setMessages(response.messages || []);
        pageRef.current = 1;
        const newest = response.messages?.[response.messages.length - 1];
        lastMessageId.current = newest?.id || null;
        setHasMore(Boolean(response.pagination?.hasMore));
      } else {
        mergeMessages(response.messages || []);
      }
      const newest = response.messages?.[response.messages.length - 1];
      if (newest) await markConversationReadRequest(session, conversationId, newest.id);
      setError(null);
      return response;
    } catch (requestError) {
      setError(requestError?.message || 'Could not load this conversation.');
      throw requestError;
    }
  }, [conversationId, session]);

  useEffect(() => {
    let active = true;
    loadMessages(true)
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    const timer = setInterval(() => {
      if (active) loadMessages(false).catch(() => {});
    }, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [loadMessages]);

  useEffect(() => {
    scrollRef.current?.scrollToEnd?.({ animated: true });
  }, [messages.length]);

  const loadOlder = async () => {
    if (!hasMore || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const response = await getMessagesRequest(session, conversationId, {
        page: pageRef.current + 1,
        limit: 50,
      });
      pageRef.current += 1;
      setHasMore(Boolean(response.pagination?.hasMore));
      mergeMessages(response.messages || [], true);
    } catch (requestError) {
      setError(requestError?.message || 'Could not load earlier messages.');
    } finally {
      setLoadingOlder(false);
    }
  };

  const pickAttachments = async () => {
    try {
      const assets = await pickDocuments({
        types: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
        multiple: true,
      });
      if (!assets.length) return;
      const remaining = Math.max(0, 5 - attachments.length);
      if (!remaining) {
        showToast('Attach up to five files per message.', 'error');
        return;
      }
      setUploading(true);
      setError(null);
      const selected = assets.slice(0, remaining);
      const uploaded = [];
      for (const asset of selected) {
        uploaded.push(await uploadResumeAttachmentRequest(session, uploadRole(session?.user), asset));
      }
      setAttachments((current) => [
        ...current,
        ...uploaded.map((item, index) => ({
          id: item.id,
          name: selected[index]?.name || 'Message attachment',
        })),
      ].slice(0, 5));
    } catch (requestError) {
      setError(requestError?.message || 'Could not upload attachment.');
    } finally {
      setUploading(false);
    }
  };

  const removeAttachment = async (assetId) => {
    try {
      await deletePendingUploadRequest(session, assetId);
      setAttachments((current) => current.filter((item) => item.id !== assetId));
    } catch (requestError) {
      setError(requestError?.message || 'Could not remove the pending attachment.');
    }
  };

  const openAttachment = async (attachmentId) => {
    try {
      const result = await getMessageAttachmentUrlRequest(session, conversationId, attachmentId);
      if (result.url) await Linking.openURL(result.url);
    } catch (requestError) {
      showToast(requestError?.message || 'Could not open private attachment.', 'error');
    }
  };

  const submitMessage = async () => {
    if (sending || (!body.trim() && !attachments.length)) return;
    setSending(true);
    setError(null);
    try {
      const response = await sendMessageRequest(
        session,
        conversationId,
        {
          body: body.trim(),
          attachments: attachments.map((item) => ({ mediaAssetId: item.id, fileName: item.name })),
        },
        createRequestKey()
      );
      if (!response?.message?.id) {
        throw new Error('The server did not confirm that your message was sent.');
      }
      setBody('');
      setAttachments([]);
    } catch (requestError) {
      setError(requestError?.message || 'Message was not sent. Retry when you are connected.');
      return;
    } finally {
      setSending(false);
    }

    try {
      await loadMessages(false);
    } catch (refreshError) {
      setError(
        `Your message was sent, but the conversation could not refresh: ${refreshError?.message || 'Please try again.'}`
      );
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <AppHeader onBack={goBack} showBack title="Conversation" />
        <LoadingState message="Loading conversation..." />
      </SafeAreaView>
    );
  }

  if (error && !conversation) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <AppHeader onBack={goBack} showBack title="Conversation" />
        <ErrorState message={error} onRetry={() => loadMessages(true)} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <AppHeader
        onBack={goBack}
        rightAction={{ icon: 'bell-outline', onPress: () => router.push('/notifications'), accessibilityLabel: 'Notifications' }}
        showBack
        subtitle={conversation?.contextTitle || 'Private conversation'}
        title="Conversation"
      />
      {error ? <InlineAlert message={error} variant="error" /> : null}
      <ScrollView
        contentContainerStyle={styles.messageList}
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
      >
        {hasMore ? (
          <AppButton loading={loadingOlder} onPress={loadOlder} title="Load earlier messages" variant="outline" />
        ) : null}
        {!messages.length ? (
          <EmptyState
            icon="message-outline"
            message="Keep the conversation relevant to this interaction. Contact details remain private."
            title="Start the conversation"
          />
        ) : messages.map((message) => {
          const mine = message.senderUserId === session?.user?.id;
          return (
            <View key={message.id} style={[styles.message, mine ? styles.mine : styles.theirs]}>
              {message.body ? <AppText color={mine ? colors.inverse : colors.text} variant="body">{message.body}</AppText> : null}
              {message.attachments?.map((attachment) => (
                <AppPressable
                  accessibilityRole="button"
                  key={attachment.id}
                  onPress={() => openAttachment(attachment.id)}
                  style={styles.attachment}
                >
                  <AppText color={mine ? colors.inverse : colors.primary} variant="label">
                    {safeDisplayName(attachment.fileName, attachment.contentType)}
                  </AppText>
                  <AppText color={mine ? colors.inverse : colors.muted} variant="caption">
                    {Math.max(1, Math.round(attachment.byteSize / 1024))} KB · Open securely
                  </AppText>
                </AppPressable>
              ))}
              <AppText color={mine ? colors.inverse : colors.muted} variant="caption">
                {new Date(message.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                {mine ? ` · ${message.status}` : ''}
              </AppText>
            </View>
          );
        })}
      </ScrollView>
      <View style={styles.composer}>
        {attachments.map((item) => (
          <View key={item.id} style={styles.pendingAttachment}>
            <AppText numberOfLines={1} style={styles.pendingName} variant="caption">{item.name}</AppText>
            <AppButton onPress={() => removeAttachment(item.id)} size="sm" title="Remove" variant="ghost" />
          </View>
        ))}
        <AppInput
          label="Message"
          maxLength={4000}
          multiline
          onChangeText={setBody}
          placeholder="Write a message..."
          value={body}
        />
        <View style={styles.composerActions}>
          <AppButton loading={uploading} onPress={pickAttachments} title="Attach file" variant="outline" />
          <AppButton
            disabled={!body.trim() && !attachments.length}
            loading={sending}
            onPress={submitMessage}
            title="Send"
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  messageList: { alignSelf: 'center', width: '100%', maxWidth: 720, flexGrow: 1, padding: spacing.lg, gap: spacing.sm, justifyContent: 'flex-end' },
  message: { maxWidth: '86%', borderRadius: radii.lg, padding: spacing.md, gap: spacing.xs },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.primary },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  attachment: { padding: spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, gap: spacing.xxs },
  composer: { alignSelf: 'center', width: '100%', maxWidth: 720, paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  pendingAttachment: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  pendingName: { flex: 1 },
  composerActions: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
});
