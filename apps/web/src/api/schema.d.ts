// Generated from apps/core/openapi.json by `pnpm --filter @area/web api:generate`. Do not edit.

export interface paths {
    "/api/about.json": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CatalogController_about"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["RegistrationController_confirm"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/confirm/resend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["RegistrationController_resend"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/google/id-token": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["GoogleIdTokenController_signIn"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/google/start": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GoogleStartController_start"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AuthController_login"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AuthController_logout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AuthController_me"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/register": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["RegistrationController_register"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/catalog/icons/{file}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CatalogController_icon"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/catalog/nodes/{ref}/params/{key}/options": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ParamOptionsController_options"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/connections": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ConnectionsController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/connections/{service}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["ConnectionsController_disconnect"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/connections/{service}/authorize": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ConnectionsController_authorize"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/connections/{service}/callback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ConnectionsController_callback"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["HealthController_check"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/ping": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PingController_ping"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/runs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RunsController_detail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/runs/{id}/nodes/{nodeId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RunsController_inspect"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/runs/{id}/rerun": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["RunsController_rerun"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/workflows": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["WorkflowController_list"];
        put?: never;
        post: operations["WorkflowController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/workflows/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["WorkflowController_get"];
        put: operations["WorkflowController_replace"];
        post?: never;
        delete: operations["WorkflowController_remove"];
        options?: never;
        head?: never;
        patch: operations["WorkflowController_setEnabled"];
        trace?: never;
    };
    "/api/workflows/{id}/runs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RunsController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        AboutJsonDto: {
            /** Format: date-time */
            generatedAt: string;
            /** @enum {number} */
            schemaVersion: 1;
            services: {
                actions: {
                    deprecated?: boolean;
                    description: {
                        en: string;
                        fr?: string;
                    };
                    id: string;
                    label: {
                        en: string;
                        fr?: string;
                    };
                    outputs: {
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        /** @enum {string} */
                        type: "string" | "number" | "boolean" | "datetime";
                    }[];
                    params: ({
                        default?: string;
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        maxLength?: number;
                        minLength?: number;
                        pattern?: string;
                        placeholder?: {
                            en: string;
                            fr?: string;
                        };
                        required?: boolean;
                        /** @enum {string} */
                        type: "string";
                    } | {
                        default?: string;
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        maxLength?: number;
                        placeholder?: {
                            en: string;
                            fr?: string;
                        };
                        required?: boolean;
                        /** @enum {string} */
                        type: "text";
                    } | {
                        default?: number;
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        integer?: boolean;
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        max?: number;
                        min?: number;
                        required?: boolean;
                        /** @enum {string} */
                        type: "number";
                    } | {
                        default?: boolean;
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        required?: boolean;
                        /** @enum {string} */
                        type: "boolean";
                    } | {
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        multiple?: boolean;
                        options: {
                            label: {
                                en: string;
                                fr?: string;
                            };
                            value: string;
                        }[];
                        required?: boolean;
                        /** @enum {string} */
                        type: "select";
                    } | {
                        dependsOn?: string[];
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        multiple?: boolean;
                        required?: boolean;
                        /** @enum {string} */
                        source: "dynamic";
                        /** @enum {string} */
                        type: "select";
                    } | {
                        /** Format: date-time */
                        default?: string;
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        required?: boolean;
                        /** @enum {string} */
                        type: "datetime";
                    } | {
                        default?: number;
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        max?: number;
                        min?: number;
                        required?: boolean;
                        /** @enum {string} */
                        type: "duration";
                    })[];
                    pollIntervalSeconds?: number;
                }[];
                auth: {
                    /** @enum {string} */
                    type: "none";
                } | {
                    scopes: string[];
                    /** @enum {string} */
                    type: "oauth2";
                };
                available: boolean;
                color: string;
                description: {
                    en: string;
                    fr?: string;
                };
                displayName: {
                    en: string;
                    fr?: string;
                };
                /** Format: starts_with */
                iconUrl: string | null;
                /** Format: date-time */
                lastSeenAt: string;
                name: string;
                reactions: {
                    deprecated?: boolean;
                    description: {
                        en: string;
                        fr?: string;
                    };
                    id: string;
                    label: {
                        en: string;
                        fr?: string;
                    };
                    outputs: {
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        /** @enum {string} */
                        type: "string" | "number" | "boolean" | "datetime";
                    }[];
                    params: ({
                        default?: string;
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        maxLength?: number;
                        minLength?: number;
                        pattern?: string;
                        placeholder?: {
                            en: string;
                            fr?: string;
                        };
                        required?: boolean;
                        /** @enum {string} */
                        type: "string";
                    } | {
                        default?: string;
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        maxLength?: number;
                        placeholder?: {
                            en: string;
                            fr?: string;
                        };
                        required?: boolean;
                        /** @enum {string} */
                        type: "text";
                    } | {
                        default?: number;
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        integer?: boolean;
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        max?: number;
                        min?: number;
                        required?: boolean;
                        /** @enum {string} */
                        type: "number";
                    } | {
                        default?: boolean;
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        required?: boolean;
                        /** @enum {string} */
                        type: "boolean";
                    } | {
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        multiple?: boolean;
                        options: {
                            label: {
                                en: string;
                                fr?: string;
                            };
                            value: string;
                        }[];
                        required?: boolean;
                        /** @enum {string} */
                        type: "select";
                    } | {
                        dependsOn?: string[];
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        multiple?: boolean;
                        required?: boolean;
                        /** @enum {string} */
                        source: "dynamic";
                        /** @enum {string} */
                        type: "select";
                    } | {
                        /** Format: date-time */
                        default?: string;
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        required?: boolean;
                        /** @enum {string} */
                        type: "datetime";
                    } | {
                        default?: number;
                        description?: {
                            en: string;
                            fr?: string;
                        };
                        key: string;
                        label: {
                            en: string;
                            fr?: string;
                        };
                        max?: number;
                        min?: number;
                        required?: boolean;
                        /** @enum {string} */
                        type: "duration";
                    })[];
                }[];
                /** @enum {number} */
                schemaVersion: 1;
                version: string;
            }[];
        };
        ConfirmDto: {
            token: string;
        };
        ConnectionsResponseDto: {
            connections: {
                connectable: boolean;
                /** Format: uri */
                installUrl?: string;
                service: string;
                /** @enum {string} */
                status: "connected" | "revoked" | "not_connected";
            }[];
        };
        CreateWorkflowDto: {
            graph: {
                nextNodeId: number;
                nodes: {
                    [key: string]: {
                        /** @enum {string} */
                        kind: "trigger";
                        next: string | null;
                        params: {
                            [key: string]: components["schemas"]["CreateWorkflowDto__schema0"];
                        };
                        ref: string;
                    } | {
                        /** @enum {string} */
                        kind: "reaction";
                        next: string | null;
                        params: {
                            [key: string]: components["schemas"]["CreateWorkflowDto__schema0"];
                        };
                        ref: string;
                    } | {
                        else: string | null;
                        /** @enum {string} */
                        kind: "condition";
                        params: {
                            /** @enum {string} */
                            join: "AND" | "OR";
                            rules: {
                                key: string;
                                /** @enum {string} */
                                operator: "eq" | "neq" | "contains" | "starts_with" | "gt" | "gte" | "lt" | "lte" | "is_null" | "not_null" | "empty" | "not_empty";
                                value?: string | number | boolean;
                            }[];
                        };
                        ref: null;
                        then: string | null;
                    };
                };
            };
            /** @description Node positions on the canvas; absent: none */
            layout?: {
                [key: string]: {
                    x: number;
                    y: number;
                };
            };
            name: string;
        };
        CreateWorkflowDto__schema0: string | number | boolean | components["schemas"]["CreateWorkflowDto__schema0"][] | {
            [key: string]: components["schemas"]["CreateWorkflowDto__schema0"];
        } | null;
        CurrentUserDto: {
            /** Format: email */
            email: string;
            /** Format: uuid */
            id: string;
            /** @description Ways this user can sign in: `credential` (password), `google` */
            providers: string[];
            /** @description As the user typed it; matching ignores case */
            username: string | null;
        };
        GoogleIdTokenSignInDto: {
            /** @description Google ID token (JWT) from Credential Manager */
            idToken: string;
            /** @description Nonce given to Credential Manager; when sent, the token must carry it */
            nonce?: string;
        };
        HealthCheckResponseDto: {
            details: {
                [key: string]: {
                    /** @enum {boolean} */
                    cachedResponse?: true;
                    configured?: boolean;
                    jobs?: number;
                    message?: string;
                    responseTime?: number;
                    /** @enum {string} */
                    status: "up" | "degraded" | "down";
                };
            };
            error?: {
                [key: string]: {
                    /** @enum {boolean} */
                    cachedResponse?: true;
                    configured?: boolean;
                    jobs?: number;
                    message?: string;
                    responseTime?: number;
                    /** @enum {string} */
                    status: "up" | "degraded" | "down";
                };
            };
            info?: {
                [key: string]: {
                    /** @enum {boolean} */
                    cachedResponse?: true;
                    configured?: boolean;
                    jobs?: number;
                    message?: string;
                    responseTime?: number;
                    /** @enum {string} */
                    status: "up" | "degraded" | "down";
                };
            };
            /** @enum {string} */
            status: "ok" | "degraded" | "error" | "shutting_down";
        };
        HealthResponseDto: {
            /** @enum {string} */
            status: "ok" | "degraded";
        };
        LoginDto: {
            /**
             * @description `web`: session cookie, no token in the body. `mobile`: token in the body, no cookie
             * @enum {string}
             */
            client: "web" | "mobile";
            /** @description Email address or username */
            identifier: string;
            password: string;
        };
        LoginResponseDto: {
            /** @description Only for `client: "mobile"`: send it as `Authorization: Bearer <token>` */
            token?: string;
            user: {
                /** Format: email */
                email: string;
                /** Format: uuid */
                id: string;
                /** @description Ways this user can sign in: `credential` (password), `google` */
                providers: string[];
                /** @description As the user typed it; matching ignores case */
                username: string | null;
            };
        };
        NodeInspectionDto: {
            attempt: number;
            deadLettered: boolean;
            decision: {
                /** @enum {string|null} */
                branch: "then" | "else" | null;
                /** @enum {string} */
                join: "AND" | "OR";
                rules: {
                    actual?: components["schemas"]["NodeInspectionDto__schema2"];
                    /** @enum {string} */
                    error?: "missing_key" | "type_mismatch";
                    key: string;
                    matched: boolean;
                    /** @enum {string} */
                    operator: "eq" | "neq" | "contains" | "starts_with" | "gt" | "gte" | "lt" | "lte" | "is_null" | "not_null" | "empty" | "not_empty";
                    value?: components["schemas"]["NodeInspectionDto__schema1"];
                }[];
            } | null;
            error: {
                code: string;
                message: string;
                retryable: boolean;
            } | null;
            /** Format: date-time */
            finishedAt: string | null;
            input: {
                sizeBytes: number;
                truncated: boolean;
                value?: components["schemas"]["NodeInspectionDto__schema0"];
            } | null;
            logs: string[] | null;
            nodeId: string;
            output: {
                sizeBytes: number;
                truncated: boolean;
                value?: components["schemas"]["NodeInspectionDto__schema0"];
            } | null;
            /** Format: date-time */
            purgedAt: string | null;
            skippedBy: string | null;
            /** Format: date-time */
            startedAt: string | null;
            /** @enum {string} */
            status: "pending" | "running" | "succeeded" | "failed" | "skipped" | "canceled";
            tries: {
                delayMs: number | null;
                durationMs: number;
                errorCode: string | null;
                number: number;
                /** Format: date-time */
                startedAt: string;
            }[];
        };
        NodeInspectionDto__schema0: string | number | boolean | components["schemas"]["NodeInspectionDto__schema0"][] | {
            [key: string]: components["schemas"]["NodeInspectionDto__schema0"];
        } | null;
        NodeInspectionDto__schema1: string | number | boolean | components["schemas"]["NodeInspectionDto__schema1"][] | {
            [key: string]: components["schemas"]["NodeInspectionDto__schema1"];
        } | null;
        NodeInspectionDto__schema2: string | number | boolean | components["schemas"]["NodeInspectionDto__schema2"][] | {
            [key: string]: components["schemas"]["NodeInspectionDto__schema2"];
        } | null;
        ParamOptionsRequestDto: {
            /** @default {} */
            values: {
                [key: string]: string;
            };
        };
        ParamOptionsResponseDto: {
            options: {
                label: string;
                value: string;
            }[];
        };
        ProblemDetailsDto: {
            /** @description Stable machine-readable reason, e.g. `validation_failed`, `invalid_credentials` */
            code: string;
            /** @description Human-readable explanation, in English; may change, do not parse it */
            detail?: string;
            /** @description Only with `code: "validation_failed"`: one entry per problem in the request */
            errors?: {
                message: string;
                /** @description Dotted path of the invalid field; empty for the whole body */
                path: string;
            }[];
            /** @description Same as the HTTP status code */
            status: number;
            /** @description HTTP status phrase, e.g. `Unauthorized` */
            title: string;
            /**
             * @description Always `about:blank`: the meaning is in `status` and `code`
             * @enum {string}
             */
            type: "about:blank";
            /** @description Only with `code: "workflow_invalid"`: why the workflow cannot be saved or enabled */
            workflowErrors?: {
                /** @enum {string} */
                code: "missing_trigger" | "trigger_kind" | "extra_trigger" | "trigger_target" | "dangling_pointer" | "merge" | "cycle" | "orphan" | "second_condition" | "next_node_id" | "invalid_reference" | "unknown_function" | "unknown_node" | "not_earlier" | "condition_source" | "unknown_ref" | "unknown_key" | "wrong_kind" | "missing_param" | "unknown_param" | "invalid_value" | "service_unavailable";
                /** @description English, for developers: clients show their own text per `code` */
                message: string;
                /** @description The node to highlight; absent for a whole-graph error */
                nodeId?: string;
                /** @description The parameter that failed, for a catalogue error */
                param?: string;
                /** @description The `{{ }}` reference that failed, without braces */
                reference?: string;
            }[];
        };
        RegisterDto: {
            /** Format: email */
            email: string;
            /**
             * @description Language of the confirmation mail and later mails
             * @enum {string}
             */
            locale: "en" | "fr";
            password: string;
            /** @description Unique, case-insensitive. Shown as typed */
            username: string;
        };
        ReplaceWorkflowDto: {
            graph: {
                nextNodeId: number;
                nodes: {
                    [key: string]: {
                        /** @enum {string} */
                        kind: "trigger";
                        next: string | null;
                        params: {
                            [key: string]: components["schemas"]["ReplaceWorkflowDto__schema0"];
                        };
                        ref: string;
                    } | {
                        /** @enum {string} */
                        kind: "reaction";
                        next: string | null;
                        params: {
                            [key: string]: components["schemas"]["ReplaceWorkflowDto__schema0"];
                        };
                        ref: string;
                    } | {
                        else: string | null;
                        /** @enum {string} */
                        kind: "condition";
                        params: {
                            /** @enum {string} */
                            join: "AND" | "OR";
                            rules: {
                                key: string;
                                /** @enum {string} */
                                operator: "eq" | "neq" | "contains" | "starts_with" | "gt" | "gte" | "lt" | "lte" | "is_null" | "not_null" | "empty" | "not_empty";
                                value?: string | number | boolean;
                            }[];
                        };
                        ref: null;
                        then: string | null;
                    };
                };
            };
            /** @description Node positions on the canvas; absent: none */
            layout?: {
                [key: string]: {
                    x: number;
                    y: number;
                };
            };
            name: string;
            /** @description The `version` the client read: a stale one answers 409 */
            version: number;
        };
        ReplaceWorkflowDto__schema0: string | number | boolean | components["schemas"]["ReplaceWorkflowDto__schema0"][] | {
            [key: string]: components["schemas"]["ReplaceWorkflowDto__schema0"];
        } | null;
        RerunDto: {
            /**
             * @description Record verbose, token-free logs for this attempt
             * @default false
             */
            debug: boolean;
            /**
             * @description `all` replays the trigger payload through every node; `failed` resumes at the failed node and reuses the outputs of the nodes that succeeded
             * @enum {string}
             */
            mode: "all" | "failed";
            /**
             * @description Run the latest valid version instead of the original; only with `mode: all`
             * @default false
             */
            useCurrentVersion: boolean;
        };
        RerunResponseDto: {
            attempt: number;
            /** Format: uuid */
            runId: string;
        };
        ResendConfirmationDto: {
            /** Format: email */
            email: string;
        };
        RunDetailDto: {
            attempt: number;
            attempts: {
                attempt: number;
                debug: boolean;
                /** Format: date-time */
                finishedAt: string | null;
                /** @enum {string} */
                mode: "initial" | "all" | "failed";
                /** Format: date-time */
                startedAt: string;
                /** @enum {string} */
                status: "running" | "succeeded" | "failed";
                version: number;
            }[];
            errorCode: string | null;
            /** Format: date-time */
            finishedAt: string | null;
            graph: {
                nextNodeId: number;
                nodes: {
                    [key: string]: {
                        /** @enum {string} */
                        kind: "trigger";
                        next: string | null;
                        params: {
                            [key: string]: components["schemas"]["RunDetailDto__schema0"];
                        };
                        ref: string;
                    } | {
                        /** @enum {string} */
                        kind: "reaction";
                        next: string | null;
                        params: {
                            [key: string]: components["schemas"]["RunDetailDto__schema0"];
                        };
                        ref: string;
                    } | {
                        else: string | null;
                        /** @enum {string} */
                        kind: "condition";
                        params: {
                            /** @enum {string} */
                            join: "AND" | "OR";
                            rules: {
                                key: string;
                                /** @enum {string} */
                                operator: "eq" | "neq" | "contains" | "starts_with" | "gt" | "gte" | "lt" | "lte" | "is_null" | "not_null" | "empty" | "not_empty";
                                value?: string | number | boolean;
                            }[];
                        };
                        ref: null;
                        then: string | null;
                    };
                };
            };
            /** Format: uuid */
            id: string;
            nodes: {
                /** @enum {string|null} */
                branch: "then" | "else" | null;
                deadLettered: boolean;
                error: {
                    code: string;
                    message: string;
                    retryable: boolean;
                } | null;
                /** Format: date-time */
                finishedAt: string | null;
                nodeId: string;
                skippedBy: string | null;
                /** Format: date-time */
                startedAt: string | null;
                /** @enum {string} */
                status: "pending" | "running" | "succeeded" | "failed" | "skipped" | "canceled";
                tries: number;
            }[];
            /** Format: date-time */
            purgedAt: string | null;
            shownAttempt: number;
            /** Format: date-time */
            startedAt: string;
            /** @enum {string} */
            status: "running" | "succeeded" | "failed";
            trigger: {
                action: string;
                eventKey: string;
            };
            version: number;
            /** Format: uuid */
            workflowId: string;
        };
        RunDetailDto__schema0: string | number | boolean | components["schemas"]["RunDetailDto__schema0"][] | {
            [key: string]: components["schemas"]["RunDetailDto__schema0"];
        } | null;
        RunPageDto: {
            items: {
                attempt: number;
                errorCode: string | null;
                /** Format: date-time */
                finishedAt: string | null;
                /** Format: uuid */
                id: string;
                /** Format: date-time */
                startedAt: string;
                /** @enum {string} */
                status: "running" | "succeeded" | "failed";
                trigger: {
                    action: string;
                    eventKey: string;
                };
                version: number;
                /** Format: uuid */
                workflowId: string;
            }[];
            nextCursor: string | null;
        };
        SessionTokenDto: {
            /** @description Session token, sent as `Authorization: Bearer <token>` */
            token: string;
        };
        SetEnabledDto: {
            enabled: boolean;
        };
        WorkflowDto: {
            /** Format: date-time */
            createdAt: string;
            enabled: boolean;
            /** @description Why the workflow is a draft; empty when valid */
            errors: {
                /** @enum {string} */
                code: "missing_trigger" | "trigger_kind" | "extra_trigger" | "trigger_target" | "dangling_pointer" | "merge" | "cycle" | "orphan" | "second_condition" | "next_node_id" | "invalid_reference" | "unknown_function" | "unknown_node" | "not_earlier" | "condition_source" | "unknown_ref" | "unknown_key" | "wrong_kind" | "missing_param" | "unknown_param" | "invalid_value" | "service_unavailable";
                /** @description English, for developers: clients show their own text per `code` */
                message: string;
                /** @description The node to highlight; absent for a whole-graph error */
                nodeId?: string;
                /** @description The parameter that failed, for a catalogue error */
                param?: string;
                /** @description The `{{ }}` reference that failed, without braces */
                reference?: string;
            }[];
            graph: {
                nextNodeId: number;
                nodes: {
                    [key: string]: {
                        /** @enum {string} */
                        kind: "trigger";
                        next: string | null;
                        params: {
                            [key: string]: components["schemas"]["WorkflowDto__schema0"];
                        };
                        ref: string;
                    } | {
                        /** @enum {string} */
                        kind: "reaction";
                        next: string | null;
                        params: {
                            [key: string]: components["schemas"]["WorkflowDto__schema0"];
                        };
                        ref: string;
                    } | {
                        else: string | null;
                        /** @enum {string} */
                        kind: "condition";
                        params: {
                            /** @enum {string} */
                            join: "AND" | "OR";
                            rules: {
                                key: string;
                                /** @enum {string} */
                                operator: "eq" | "neq" | "contains" | "starts_with" | "gt" | "gte" | "lt" | "lte" | "is_null" | "not_null" | "empty" | "not_empty";
                                value?: string | number | boolean;
                            }[];
                        };
                        ref: null;
                        then: string | null;
                    };
                };
            };
            /** Format: uuid */
            id: string;
            /** @description Node positions on the canvas; empty when none were saved */
            layout: {
                [key: string]: {
                    x: number;
                    y: number;
                };
            };
            name: string;
            /** @enum {string} */
            status: "draft" | "valid";
            /** Format: date-time */
            updatedAt: string;
            version: number;
        };
        WorkflowDto__schema0: string | number | boolean | components["schemas"]["WorkflowDto__schema0"][] | {
            [key: string]: components["schemas"]["WorkflowDto__schema0"];
        } | null;
        WorkflowSummaryDto: {
            enabled: boolean;
            /** Format: uuid */
            id: string;
            name: string;
            /** @enum {string} */
            status: "draft" | "valid";
            /** Format: date-time */
            updatedAt: string;
            version: number;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    CatalogController_about: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AboutJsonDto"];
                };
            };
        };
    };
    RegistrationController_confirm: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ConfirmDto"];
            };
        };
        responses: {
            /** @description Account confirmed: the user can log in */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description `confirmation_expired` (offer a resend) or `confirmation_invalid`. `validation_failed`: one `errors[]` entry per invalid field */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `foreign_origin`: cross-site request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `too_many_requests` */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    RegistrationController_resend: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ResendConfirmationDto"];
            };
        };
        responses: {
            /** @description If this address needs confirming, a new link is on its way */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description `validation_failed`: one `errors[]` entry per invalid field */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `foreign_origin`: cross-site request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `too_many_requests`: too many attempts from this client or for this address */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    GoogleIdTokenController_signIn: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["GoogleIdTokenSignInDto"];
            };
        };
        responses: {
            /** @description Signed in; no cookie is set */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionTokenDto"];
                };
            };
            /** @description `validation_failed`: one `errors[]` entry per invalid field */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `unauthorized`: invalid, expired or foreign ID token, or a nonce that does not match */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `forbidden`: Google has not verified this email. `foreign_origin`: cross-site request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `conflict`: an unconfirmed local account uses this email: confirm it, or wait 24 h */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `too_many_requests`: too many attempts from this client */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `service_unavailable`: Google sign-in is not configured */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    GoogleStartController_start: {
        parameters: {
            query?: {
                /** @description Path of the web client to open once signed in; the home page by default */
                redirect?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Redirects to Google's consent page, or to the web login page with `?error=google_unavailable` when Google sign-in is not configured */
            302: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description `validation_failed`: `redirect` is not a path of the web client */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `too_many_requests`: too many attempts from this client */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    AuthController_login: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoginDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoginResponseDto"];
                };
            };
            /** @description `validation_failed`: one `errors[]` entry per invalid field */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `invalid_credentials`, whatever was wrong */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `email_not_confirmed`: the client can offer a resend. `foreign_origin`: cross-site request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `too_many_requests`: too many attempts from this client or for this account */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    AuthController_logout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Session revoked */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `foreign_origin`: cross-site request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    AuthController_me: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CurrentUserDto"];
                };
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    RegistrationController_register: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RegisterDto"];
            };
        };
        responses: {
            /** @description Check your inbox: the confirmation link is valid 24 h */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description `validation_failed`: one `errors[]` entry per invalid field */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `foreign_origin`: cross-site request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `username_taken` */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `too_many_requests`: too many attempts from this client or for this address */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    CatalogController_icon: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                file: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The sanitized SVG icon of a service */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description `not_found`: no such service, or not its current icon */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    ParamOptionsController_options: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                key: string;
                ref: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ParamOptionsRequestDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ParamOptionsResponseDto"];
                };
            };
            /** @description `dependency_missing`: a parameter it `dependsOn` has no value yet. `validation_failed`: one `errors[]` entry per invalid field */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `foreign_origin`: cross-site request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `not_found`: no such node, or the parameter is not a dynamic select */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `not_connected`: connect the service first. `connection_revoked`: reconnect it */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `too_many_requests`: more than 30 lists a minute for this user, or 120 for this IP */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `service_unavailable`: the connector is down or did not answer in time */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    ConnectionsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ConnectionsResponseDto"];
                };
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    ConnectionsController_disconnect: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                service: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Not connected anymore */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `foreign_origin`: cross-site request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    ConnectionsController_authorize: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                service: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description To the provider's consent page */
            302: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `unknown_service`: no OAuth2 service by that name */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `not_connectable`: the server has no OAuth2 client for it */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    ConnectionsController_callback: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                service: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description To the web page `/connections?service=<service>&result=<connectionResult>`, or to the service's `installUrl` on a first connection */
            302: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    HealthController_check: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description `ok`, or `degraded` (Google) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HealthCheckResponseDto"];
                };
            };
            /** @description `error`: a required dependency is down; `shutting_down` */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HealthCheckResponseDto"];
                };
            };
        };
    };
    PingController_ping: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HealthResponseDto"];
                };
            };
        };
    };
    RunsController_detail: {
        parameters: {
            query?: {
                attempt?: number;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RunDetailDto"];
                };
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `not_found`: no such run, or it belongs to someone else, or the run has no such attempt */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    RunsController_inspect: {
        parameters: {
            query?: {
                attempt?: number;
            };
            header?: never;
            path: {
                id: string;
                nodeId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NodeInspectionDto"];
                };
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `not_found`: no such run, or it belongs to someone else, or the run has no such attempt, or its graph has no such node */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    RunsController_rerun: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RerunDto"];
            };
        };
        responses: {
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RerunResponseDto"];
                };
            };
            /** @description `validation_failed`: one `errors[]` entry per invalid field */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `foreign_origin`: cross-site request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `not_found`: no such run, or it belongs to someone else */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `run_running`: the current attempt has not ended; `run_nothing_failed`: mode `failed` on a run that succeeded; `run_payload_unavailable`: the trigger payload or an output it needs was purged or truncated */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `rerun_option_not_allowed`: `useCurrentVersion` with mode `failed`; `workflow_not_runnable`: `useCurrentVersion` on a deleted workflow or a draft */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    WorkflowController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Newest first, without the graph */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkflowSummaryDto"][];
                };
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    WorkflowController_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateWorkflowDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkflowDto"];
                };
            };
            /** @description `validation_failed`: one `errors[]` entry per invalid field */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `foreign_origin`: cross-site request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `workflow_limit`: the user already has the most workflows allowed */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    WorkflowController_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkflowDto"];
                };
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `not_found`: no such workflow, or it belongs to someone else */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    WorkflowController_replace: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReplaceWorkflowDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkflowDto"];
                };
            };
            /** @description `validation_failed`: one `errors[]` entry per invalid field */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `foreign_origin`: cross-site request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `not_found`: no such workflow, or it belongs to someone else */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `workflow_stale`: the version is behind, reload the workflow */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `workflow_invalid`: the workflow does not validate; `workflowErrors` says why (only on an enabled workflow) */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    WorkflowController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `foreign_origin`: cross-site request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `not_found`: no such workflow, or it belongs to someone else */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    WorkflowController_setEnabled: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetEnabledDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkflowDto"];
                };
            };
            /** @description `validation_failed`: one `errors[]` entry per invalid field */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `foreign_origin`: cross-site request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `not_found`: no such workflow, or it belongs to someone else */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `workflow_invalid`: the workflow does not validate; `workflowErrors` says why */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
    RunsController_list: {
        parameters: {
            query?: {
                /** @description `nextCursor` of the previous page; absent for the first page */
                cursor?: string;
                limit?: number;
                /** @description Only runs with this status */
                status?: "running" | "succeeded" | "failed";
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RunPageDto"];
                };
            };
            /** @description `invalid_cursor`: the cursor was not returned by this API */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `unauthorized`: no valid session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
            /** @description `not_found`: no such workflow, or it belongs to someone else */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetailsDto"];
                };
            };
        };
    };
}
