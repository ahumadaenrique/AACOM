import { prisma } from '@/lib/prisma';

export interface ElevenLabsKeyValidation {
  valid: boolean;
  error?: string;
  userName?: string;
  tier?: string;
}

/**
 * Valida si la API Key proporcionada es legítima en ElevenLabs.
 */
export async function validateElevenLabsKey(apiKey: string): Promise<ElevenLabsKeyValidation> {
  try {
    const res = await fetch('https://api.elevenlabs.io/v1/user', {
      headers: {
        'xi-api-key': apiKey.trim()
      }
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return { valid: false, error: 'API Key de ElevenLabs inválida o sin permisos.' };
      }
      return { valid: false, error: `Error de ElevenLabs (${res.status}): ${await res.text()}` };
    }

    const userData = await res.json();
    return {
      valid: true,
      userName: userData?.first_name || userData?.email || 'Usuario ElevenLabs',
      tier: userData?.subscription?.tier || 'free'
    };
  } catch (err: any) {
    return { valid: false, error: err.message || 'No se pudo conectar con ElevenLabs.' };
  }
}

/**
 * Garantiza que la cuenta de ElevenLabs de la agencia tenga un agente Conversational AI
 * listo y configurado ("aacomsoft Academia PRO").
 * Si no existe, lo crea automáticamente vía API de ElevenLabs con cero intervención manual.
 */
export async function getOrProvisionAgencyAgent(agencyId: string, apiKey: string, agencyName = 'la firma patrimonial', isPrimaryAacomAgency = false): Promise<string | null> {
  try {
    const cleanKey = apiKey.trim();

    // 1. Revisar si ya existe un agente creado previamente en la cuenta de ElevenLabs
    const listResp = await fetch('https://api.elevenlabs.io/v1/convai/agents', {
      headers: {
        'xi-api-key': cleanKey
      }
    });

    if (listResp.ok) {
      const data = await listResp.json();
      const agents = data.agents || [];
      const existing =
        agents.find((a: any) => a.name === `${agencyName} Academia PRO`) ||
        (isPrimaryAacomAgency
          ? agents.find((a: any) => a.name === 'AACOM Academia PRO' || a.name === 'AACOM Simulador PRO')
          : undefined) ||
        agents.find((a: any) => a.name?.includes('Academia PRO'));

      if (existing?.agent_id) {
        await prisma.agency.update({
          where: { id: agencyId },
          data: { elevenLabsVoiceId: existing.agent_id }
        });
        return existing.agent_id;
      }
    }

    // 2. Si no existe, crear automáticamente el agente Conversational AI en la cuenta del cliente
    const buildCreatePayload = (
      llmModel: 'gemini-3.8-flash' | 'gemini-2.5-flash',
      ttsModelId: 'eleven_flash_v2_5' | 'eleven_turbo_v2_5'
    ) => ({
      name: `${agencyName} Academia PRO`,
      platform_settings: {
        overrides: {
          conversation_config_override: {
            tts: {
              voice_id: true,
              speed: true,
              stability: true,
              similarity_boost: true
            },
            agent: {
              first_message: true,
              language: true,
              prompt: {
                prompt: true,
                llm: true
              }
            }
          }
        }
      },
      conversation_config: {
        agent: {
          prompt: {
            prompt: `Eres un prospecto mexicano participando en una sesión interactiva de entrenamiento comercial de ${agencyName}.`,
            llm: llmModel,
            temperature: 0.35
          },
          first_message: 'Hola, buenas tardes.',
          language: 'es'
        },
        tts: {
          model_id: ttsModelId,
          voice_id: 'TNuNcwk4LzbPpi1XEANc'
        }
      }
    });

    const requestCreateAgent = (payload: Record<string, any>) =>
      fetch('https://api.elevenlabs.io/v1/convai/agents/create', {
        method: 'POST',
        headers: {
          'xi-api-key': cleanKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

    let createResp = await requestCreateAgent(
      buildCreatePayload('gemini-3.8-flash', 'eleven_flash_v2_5')
    );

    if (!createResp.ok) {
      const primaryErr = await createResp.text().catch(() => '');
      console.warn(
        `[ElevenLabs] Primary agent creation failed (${createResp.status}): ${primaryErr.slice(0, 180)} — retrying with fallback models`
      );
      createResp = await requestCreateAgent(
        buildCreatePayload('gemini-2.5-flash', 'eleven_turbo_v2_5')
      );
    }

    if (createResp.ok) {
      const createData = await createResp.json();
      const newAgentId = createData.agent_id;
      if (newAgentId) {
        await prisma.agency.update({
          where: { id: agencyId },
          data: { elevenLabsVoiceId: newAgentId }
        });
        return newAgentId;
      }
    } else {
      console.error('Error auto-provisioning ElevenLabs agent for agency:', await createResp.text());
    }

  } catch (error) {
    console.error('Exception in getOrProvisionAgencyAgent:', error);
  }

  return null;
}
