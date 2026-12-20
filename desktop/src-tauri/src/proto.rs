use bytes::{Buf, BufMut, BytesMut};
use prost::Message;
use thiserror::Error;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

#[allow(clippy::large_enum_variant)]
pub mod v1 {
    include!(concat!(env!("OUT_DIR"), "/bridgerdroid.proto.v1.rs"));
}

pub const PROTOCOL_VERSION: u32 = 1;
pub const MIN_SUPPORTED_VERSION: u32 = 1;
pub const FRAME_MAGIC: [u8; 2] = [0x42, 0x44]; // "BD"
pub const FRAME_VERSION: u8 = 1;
pub const MAX_FRAME_LEN: usize = 16 * 1024 * 1024;

pub const CHANNEL_CONTROL: u8 = 0;
pub const CHANNEL_BULK: u8 = 1;
pub const CHANNEL_REALTIME: u8 = 2;

pub const FLAG_SENSITIVE: u8 = 0b0000_1000;

/// Capability bits shared in Hello / HelloAck (PROTOCOL.md §4)
pub mod caps {
    pub const CLIPBOARD_TEXT: u64 = 1 << 0;
    pub const CLIPBOARD_IMAGE: u64 = 1 << 1;
    pub const OTP_BRIDGE: u64 = 1 << 2;
    pub const GALLERY_MEDIASTORE: u64 = 1 << 3;
    pub const FILE_TRANSFER: u64 = 1 << 4;
    pub const NOTIFICATIONS: u64 = 1 << 5;
    pub const CALLS_SMS: u64 = 1 << 6;
    pub const DOCK_CONTROLS: u64 = 1 << 7;
    pub const AUDIO_MIXER: u64 = 1 << 8;
    pub const INPUT_TO_PC: u64 = 1 << 9;
    pub const INPUT_TO_PHONE: u64 = 1 << 10;
    pub const VIRTUAL_CAM: u64 = 1 << 11;
    pub const VIRTUAL_MIC: u64 = 1 << 12;
    pub const PC_AUDIO_TO_PHONE: u64 = 1 << 13;
    pub const SCREEN_MIRROR: u64 = 1 << 14;
    pub const MIRROR_AUDIO: u64 = 1 << 15;
    pub const POWER_COMMANDS: u64 = 1 << 16;
    pub const MEDIA_SMTC: u64 = 1 << 17;
    pub const FIND_DEVICE: u64 = 1 << 18;
    pub const STORAGE_BROWSE: u64 = 1 << 19;

    pub fn desktop_phase1() -> u64 {
        CLIPBOARD_TEXT
            | CLIPBOARD_IMAGE
            | OTP_BRIDGE
            | GALLERY_MEDIASTORE
            | FILE_TRANSFER
            | NOTIFICATIONS
            | CALLS_SMS
            | DOCK_CONTROLS
            | AUDIO_MIXER
            | INPUT_TO_PC
            | INPUT_TO_PHONE
            | VIRTUAL_CAM
            | VIRTUAL_MIC
            | PC_AUDIO_TO_PHONE
            | SCREEN_MIRROR
            | MIRROR_AUDIO
            | POWER_COMMANDS
            | MEDIA_SMTC
            | FIND_DEVICE
            | STORAGE_BROWSE
    }
}

#[derive(Debug, Error)]
pub enum FrameError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("invalid frame magic: {0:02x?}")]
    InvalidMagic([u8; 2]),
    #[error("unsupported frame version: {0}")]
    UnsupportedVersion(u8),
    #[error("frame length {0} exceeds max {MAX_FRAME_LEN}")]
    FrameTooLarge(usize),
    #[error("protobuf decode error: {0}")]
    Decode(#[from] prost::DecodeError),
}

pub struct DecodedFrame {
    pub channel: u8,
    pub flags: u8,
    pub envelope: v1::Envelope,
}

pub fn encode_frame(channel: u8, flags: u8, envelope: &v1::Envelope) -> Vec<u8> {
    let payload_len = envelope.encoded_len();
    let mut buf = BytesMut::with_capacity(8 + payload_len);
    buf.put_slice(&FRAME_MAGIC);
    buf.put_u8(FRAME_VERSION);
    buf.put_u8((channel & 0x03) | (flags & 0xFC));
    buf.put_u32(payload_len as u32);
    envelope.encode(&mut buf).expect("BytesMut capacity sufficient");
    buf.to_vec()
}

pub fn decode_frame_bytes(mut raw: &[u8]) -> Result<(DecodedFrame, usize), FrameError> {
    if raw.len() < 8 {
        return Err(FrameError::Io(std::io::Error::new(
            std::io::ErrorKind::UnexpectedEof,
            "header shorter than 8 bytes",
        )));
    }
    let magic = [raw[0], raw[1]];
    if magic != FRAME_MAGIC {
        return Err(FrameError::InvalidMagic(magic));
    }
    let version = raw[2];
    if version != FRAME_VERSION {
        return Err(FrameError::UnsupportedVersion(version));
    }
    let chan_flags = raw[3];
    let channel = chan_flags & 0x03;
    let flags = chan_flags & 0xFC;
    raw.advance(4);
    let len = raw.get_u32() as usize;
    if len > MAX_FRAME_LEN {
        return Err(FrameError::FrameTooLarge(len));
    }
    if raw.len() < len {
        return Err(FrameError::Io(std::io::Error::new(
            std::io::ErrorKind::UnexpectedEof,
            "incomplete frame body",
        )));
    }
    let envelope = v1::Envelope::decode(&raw[..len])?;
    Ok((
        DecodedFrame {
            channel,
            flags,
            envelope,
        },
        8 + len,
    ))
}

pub async fn write_frame<W: AsyncWrite + Unpin>(
    writer: &mut W,
    channel: u8,
    flags: u8,
    envelope: &v1::Envelope,
) -> Result<(), FrameError> {
    let bytes = encode_frame(channel, flags, envelope);
    writer.write_all(&bytes).await?;
    writer.flush().await?;
    Ok(())
}

pub async fn read_frame<R: AsyncRead + Unpin>(reader: &mut R) -> Result<DecodedFrame, FrameError> {
    let mut header = [0u8; 8];
    reader.read_exact(&mut header).await?;
    let magic = [header[0], header[1]];
    if magic != FRAME_MAGIC {
        return Err(FrameError::InvalidMagic(magic));
    }
    if header[2] != FRAME_VERSION {
        return Err(FrameError::UnsupportedVersion(header[2]));
    }
    let chan_flags = header[3];
    let channel = chan_flags & 0x03;
    let flags = chan_flags & 0xFC;
    let len = u32::from_be_bytes([header[4], header[5], header[6], header[7]]) as usize;
    if len > MAX_FRAME_LEN {
        return Err(FrameError::FrameTooLarge(len));
    }
    let mut body = vec![0u8; len];
    reader.read_exact(&mut body).await?;
    let envelope = v1::Envelope::decode(&body[..])?;
    Ok(DecodedFrame {
        channel,
        flags,
        envelope,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_ping_frame() {
        let env = v1::Envelope {
            seq: 42,
            ack: 41,
            timestamp_ms: 1700000000,
            payload: Some(v1::envelope::Payload::Ping(v1::Ping {
                nonce: 999,
                client_ts_ns: 123456789,
            })),
        };
        let bytes = encode_frame(CHANNEL_CONTROL, 0, &env);
        assert_eq!(&bytes[0..2], b"BD");
        assert_eq!(bytes[2], 1);
        assert_eq!(bytes[3], CHANNEL_CONTROL);
        let (decoded, consumed) = decode_frame_bytes(&bytes).expect("decode succeeds");
        assert_eq!(consumed, bytes.len());
        assert_eq!(decoded.channel, CHANNEL_CONTROL);
        assert_eq!(decoded.envelope.seq, 42);
        match decoded.envelope.payload {
            Some(v1::envelope::Payload::Ping(p)) => assert_eq!(p.nonce, 999),
            other => panic!("unexpected payload: {other:?}"),
        }
    }

    #[test]
    fn rejects_bad_magic() {
        let bad = [0x00, 0x00, 1, 0, 0, 0, 0, 0];
        let err = decode_frame_bytes(&bad).err().expect("must fail");
        assert!(matches!(err, FrameError::InvalidMagic([0, 0])));
    }
}
