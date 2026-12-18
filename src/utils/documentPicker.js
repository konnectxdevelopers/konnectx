import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

const MIME_EXTENSIONS = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function isProviderDocumentId(value) {
  const name = String(value || '').trim();
  return (
    !name ||
    name.length > 80 ||
    /[:;=%]/.test(name) ||
    /^(content|file):/i.test(name) ||
    /^\d+$/.test(name) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(name) ||
    /^[A-Za-z0-9+/_-]{24,}={0,2}$/.test(name)
  );
}

export function safeDisplayName(name, mimeType) {
  const raw = String(name || '').trim();
  if (!isProviderDocumentId(raw)) return raw;
  const extension = MIME_EXTENSIONS[mimeType];
  return extension ? `Attachment.${extension}` : 'Attachment';
}

export function friendlyFileName(name, mimeType) {
  return safeDisplayName(name, mimeType);
}

function toAsset(file) {
  if (!file) return null;
  const mimeType = file.type || undefined;
  return {
    uri: file.uri,
    name: friendlyFileName(file.name, mimeType),
    size: Number.isFinite(file.size) ? file.size : undefined,
    mimeType,
    type: mimeType,
  };
}

/**
 * Cross-platform document picker that returns upload-friendly assets.
 *
 * On native we use expo-file-system's File.pickFileAsync because it hands back
 * a content:// URI (with read permission) that the Expo File API and expo/fetch
 * can read directly. expo-document-picker's copied cache files live outside the
 * scoped directories allowed by Expo Go's filesystem permission service, which
 * causes "isn't readable" / "Missing READ permission" upload failures.
 */
export async function pickDocuments({
  types = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
  multiple = false,
} = {}) {
  const mimeTypes = Array.isArray(types) ? types : [types];

  if (Platform.OS !== 'web') {
    try {
      if (multiple) {
        const result = await File.pickFileAsync({ mimeTypes, multipleFiles: true });
        if (result.canceled) return [];
        const files = Array.isArray(result.result) ? result.result : [result.result];
        return files.map(toAsset).filter(Boolean);
      }
      const result = await File.pickFileAsync({ mimeTypes });
      if (result.canceled) return [];
      const asset = toAsset(result.result);
      return asset ? [asset] : [];
    } catch (error) {
      // If the newer picker is unavailable, fall through to expo-document-picker.
      if (__DEV__) {
        console.warn('Native file picker failed, falling back to document picker.', error);
      }
    }
  }

  const result = await DocumentPicker.getDocumentAsync({
    type: mimeTypes,
    copyToCacheDirectory: Platform.OS === 'web',
    multiple,
  });
  if (result.canceled || !result.assets?.length) return [];
  return result.assets.map(toAsset).filter(Boolean);
}
