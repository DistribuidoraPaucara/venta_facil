import { queryParams, type RouteQueryOptions, type RouteDefinition, type RouteFormDefinition, applyUrlDefaults } from './../../../../../wayfinder'
/**
* @see \App\Http\Controllers\Api\EgresosController::store
 * @see app/Http/Controllers/Api/EgresosController.php:149
 * @route '/api/app/egresos'
 */
const storeade30ad2141819bb3cf2a7d3b15c5950 = (options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: storeade30ad2141819bb3cf2a7d3b15c5950.url(options),
    method: 'post',
})

storeade30ad2141819bb3cf2a7d3b15c5950.definition = {
    methods: ["post"],
    url: '/api/app/egresos',
} satisfies RouteDefinition<["post"]>

/**
* @see \App\Http\Controllers\Api\EgresosController::store
 * @see app/Http/Controllers/Api/EgresosController.php:149
 * @route '/api/app/egresos'
 */
storeade30ad2141819bb3cf2a7d3b15c5950.url = (options?: RouteQueryOptions) => {
    return storeade30ad2141819bb3cf2a7d3b15c5950.definition.url + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\EgresosController::store
 * @see app/Http/Controllers/Api/EgresosController.php:149
 * @route '/api/app/egresos'
 */
storeade30ad2141819bb3cf2a7d3b15c5950.post = (options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: storeade30ad2141819bb3cf2a7d3b15c5950.url(options),
    method: 'post',
})

    /**
* @see \App\Http\Controllers\Api\EgresosController::store
 * @see app/Http/Controllers/Api/EgresosController.php:149
 * @route '/api/app/egresos'
 */
    const storeade30ad2141819bb3cf2a7d3b15c5950Form = (options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
        action: storeade30ad2141819bb3cf2a7d3b15c5950.url(options),
        method: 'post',
    })

            /**
* @see \App\Http\Controllers\Api\EgresosController::store
 * @see app/Http/Controllers/Api/EgresosController.php:149
 * @route '/api/app/egresos'
 */
        storeade30ad2141819bb3cf2a7d3b15c5950Form.post = (options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
            action: storeade30ad2141819bb3cf2a7d3b15c5950.url(options),
            method: 'post',
        })
    
    storeade30ad2141819bb3cf2a7d3b15c5950.form = storeade30ad2141819bb3cf2a7d3b15c5950Form
    /**
* @see \App\Http\Controllers\Api\EgresosController::store
 * @see app/Http/Controllers/Api/EgresosController.php:149
 * @route '/api/egresos'
 */
const storeaa2be51e4ed52f1b34378d5d9088625b = (options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: storeaa2be51e4ed52f1b34378d5d9088625b.url(options),
    method: 'post',
})

storeaa2be51e4ed52f1b34378d5d9088625b.definition = {
    methods: ["post"],
    url: '/api/egresos',
} satisfies RouteDefinition<["post"]>

/**
* @see \App\Http\Controllers\Api\EgresosController::store
 * @see app/Http/Controllers/Api/EgresosController.php:149
 * @route '/api/egresos'
 */
storeaa2be51e4ed52f1b34378d5d9088625b.url = (options?: RouteQueryOptions) => {
    return storeaa2be51e4ed52f1b34378d5d9088625b.definition.url + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\EgresosController::store
 * @see app/Http/Controllers/Api/EgresosController.php:149
 * @route '/api/egresos'
 */
storeaa2be51e4ed52f1b34378d5d9088625b.post = (options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: storeaa2be51e4ed52f1b34378d5d9088625b.url(options),
    method: 'post',
})

    /**
* @see \App\Http\Controllers\Api\EgresosController::store
 * @see app/Http/Controllers/Api/EgresosController.php:149
 * @route '/api/egresos'
 */
    const storeaa2be51e4ed52f1b34378d5d9088625bForm = (options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
        action: storeaa2be51e4ed52f1b34378d5d9088625b.url(options),
        method: 'post',
    })

            /**
* @see \App\Http\Controllers\Api\EgresosController::store
 * @see app/Http/Controllers/Api/EgresosController.php:149
 * @route '/api/egresos'
 */
        storeaa2be51e4ed52f1b34378d5d9088625bForm.post = (options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
            action: storeaa2be51e4ed52f1b34378d5d9088625b.url(options),
            method: 'post',
        })
    
    storeaa2be51e4ed52f1b34378d5d9088625b.form = storeaa2be51e4ed52f1b34378d5d9088625bForm

export const store = {
    '/api/app/egresos': storeade30ad2141819bb3cf2a7d3b15c5950,
    '/api/egresos': storeaa2be51e4ed52f1b34378d5d9088625b,
}

/**
* @see \App\Http\Controllers\Api\EgresosController::indexApp
 * @see app/Http/Controllers/Api/EgresosController.php:48
 * @route '/api/app/egresos'
 */
export const indexApp = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: indexApp.url(options),
    method: 'get',
})

indexApp.definition = {
    methods: ["get","head"],
    url: '/api/app/egresos',
} satisfies RouteDefinition<["get","head"]>

/**
* @see \App\Http\Controllers\Api\EgresosController::indexApp
 * @see app/Http/Controllers/Api/EgresosController.php:48
 * @route '/api/app/egresos'
 */
indexApp.url = (options?: RouteQueryOptions) => {
    return indexApp.definition.url + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\EgresosController::indexApp
 * @see app/Http/Controllers/Api/EgresosController.php:48
 * @route '/api/app/egresos'
 */
indexApp.get = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: indexApp.url(options),
    method: 'get',
})
/**
* @see \App\Http\Controllers\Api\EgresosController::indexApp
 * @see app/Http/Controllers/Api/EgresosController.php:48
 * @route '/api/app/egresos'
 */
indexApp.head = (options?: RouteQueryOptions): RouteDefinition<'head'> => ({
    url: indexApp.url(options),
    method: 'head',
})

    /**
* @see \App\Http\Controllers\Api\EgresosController::indexApp
 * @see app/Http/Controllers/Api/EgresosController.php:48
 * @route '/api/app/egresos'
 */
    const indexAppForm = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
        action: indexApp.url(options),
        method: 'get',
    })

            /**
* @see \App\Http\Controllers\Api\EgresosController::indexApp
 * @see app/Http/Controllers/Api/EgresosController.php:48
 * @route '/api/app/egresos'
 */
        indexAppForm.get = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: indexApp.url(options),
            method: 'get',
        })
            /**
* @see \App\Http\Controllers\Api\EgresosController::indexApp
 * @see app/Http/Controllers/Api/EgresosController.php:48
 * @route '/api/app/egresos'
 */
        indexAppForm.head = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: indexApp.url({
                        [options?.mergeQuery ? 'mergeQuery' : 'query']: {
                            _method: 'HEAD',
                            ...(options?.query ?? options?.mergeQuery ?? {}),
                        }
                    }),
            method: 'get',
        })
    
    indexApp.form = indexAppForm
/**
* @see \App\Http\Controllers\Api\EgresosController::showApp
 * @see app/Http/Controllers/Api/EgresosController.php:90
 * @route '/api/app/egresos/{egreso}'
 */
export const showApp = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: showApp.url(args, options),
    method: 'get',
})

showApp.definition = {
    methods: ["get","head"],
    url: '/api/app/egresos/{egreso}',
} satisfies RouteDefinition<["get","head"]>

/**
* @see \App\Http\Controllers\Api\EgresosController::showApp
 * @see app/Http/Controllers/Api/EgresosController.php:90
 * @route '/api/app/egresos/{egreso}'
 */
showApp.url = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions) => {
    if (typeof args === 'string' || typeof args === 'number') {
        args = { egreso: args }
    }

            if (typeof args === 'object' && !Array.isArray(args) && 'id' in args) {
            args = { egreso: args.id }
        }
    
    if (Array.isArray(args)) {
        args = {
                    egreso: args[0],
                }
    }

    args = applyUrlDefaults(args)

    const parsedArgs = {
                        egreso: typeof args.egreso === 'object'
                ? args.egreso.id
                : args.egreso,
                }

    return showApp.definition.url
            .replace('{egreso}', parsedArgs.egreso.toString())
            .replace(/\/+$/, '') + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\EgresosController::showApp
 * @see app/Http/Controllers/Api/EgresosController.php:90
 * @route '/api/app/egresos/{egreso}'
 */
showApp.get = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: showApp.url(args, options),
    method: 'get',
})
/**
* @see \App\Http\Controllers\Api\EgresosController::showApp
 * @see app/Http/Controllers/Api/EgresosController.php:90
 * @route '/api/app/egresos/{egreso}'
 */
showApp.head = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'head'> => ({
    url: showApp.url(args, options),
    method: 'head',
})

    /**
* @see \App\Http\Controllers\Api\EgresosController::showApp
 * @see app/Http/Controllers/Api/EgresosController.php:90
 * @route '/api/app/egresos/{egreso}'
 */
    const showAppForm = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
        action: showApp.url(args, options),
        method: 'get',
    })

            /**
* @see \App\Http\Controllers\Api\EgresosController::showApp
 * @see app/Http/Controllers/Api/EgresosController.php:90
 * @route '/api/app/egresos/{egreso}'
 */
        showAppForm.get = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: showApp.url(args, options),
            method: 'get',
        })
            /**
* @see \App\Http\Controllers\Api\EgresosController::showApp
 * @see app/Http/Controllers/Api/EgresosController.php:90
 * @route '/api/app/egresos/{egreso}'
 */
        showAppForm.head = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: showApp.url(args, {
                        [options?.mergeQuery ? 'mergeQuery' : 'query']: {
                            _method: 'HEAD',
                            ...(options?.query ?? options?.mergeQuery ?? {}),
                        }
                    }),
            method: 'get',
        })
    
    showApp.form = showAppForm
/**
* @see \App\Http\Controllers\Api\EgresosController::anular
 * @see app/Http/Controllers/Api/EgresosController.php:374
 * @route '/api/app/egresos/{egreso}/anular'
 */
const anularf1ab4bb2dbae01f62e211df99741c163 = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: anularf1ab4bb2dbae01f62e211df99741c163.url(args, options),
    method: 'post',
})

anularf1ab4bb2dbae01f62e211df99741c163.definition = {
    methods: ["post"],
    url: '/api/app/egresos/{egreso}/anular',
} satisfies RouteDefinition<["post"]>

/**
* @see \App\Http\Controllers\Api\EgresosController::anular
 * @see app/Http/Controllers/Api/EgresosController.php:374
 * @route '/api/app/egresos/{egreso}/anular'
 */
anularf1ab4bb2dbae01f62e211df99741c163.url = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions) => {
    if (typeof args === 'string' || typeof args === 'number') {
        args = { egreso: args }
    }

            if (typeof args === 'object' && !Array.isArray(args) && 'id' in args) {
            args = { egreso: args.id }
        }
    
    if (Array.isArray(args)) {
        args = {
                    egreso: args[0],
                }
    }

    args = applyUrlDefaults(args)

    const parsedArgs = {
                        egreso: typeof args.egreso === 'object'
                ? args.egreso.id
                : args.egreso,
                }

    return anularf1ab4bb2dbae01f62e211df99741c163.definition.url
            .replace('{egreso}', parsedArgs.egreso.toString())
            .replace(/\/+$/, '') + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\EgresosController::anular
 * @see app/Http/Controllers/Api/EgresosController.php:374
 * @route '/api/app/egresos/{egreso}/anular'
 */
anularf1ab4bb2dbae01f62e211df99741c163.post = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: anularf1ab4bb2dbae01f62e211df99741c163.url(args, options),
    method: 'post',
})

    /**
* @see \App\Http\Controllers\Api\EgresosController::anular
 * @see app/Http/Controllers/Api/EgresosController.php:374
 * @route '/api/app/egresos/{egreso}/anular'
 */
    const anularf1ab4bb2dbae01f62e211df99741c163Form = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
        action: anularf1ab4bb2dbae01f62e211df99741c163.url(args, options),
        method: 'post',
    })

            /**
* @see \App\Http\Controllers\Api\EgresosController::anular
 * @see app/Http/Controllers/Api/EgresosController.php:374
 * @route '/api/app/egresos/{egreso}/anular'
 */
        anularf1ab4bb2dbae01f62e211df99741c163Form.post = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
            action: anularf1ab4bb2dbae01f62e211df99741c163.url(args, options),
            method: 'post',
        })
    
    anularf1ab4bb2dbae01f62e211df99741c163.form = anularf1ab4bb2dbae01f62e211df99741c163Form
    /**
* @see \App\Http\Controllers\Api\EgresosController::anular
 * @see app/Http/Controllers/Api/EgresosController.php:374
 * @route '/api/egresos/{egreso}/anular'
 */
const anular7a3a7715a7b70cf03d1172aff9433328 = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: anular7a3a7715a7b70cf03d1172aff9433328.url(args, options),
    method: 'post',
})

anular7a3a7715a7b70cf03d1172aff9433328.definition = {
    methods: ["post"],
    url: '/api/egresos/{egreso}/anular',
} satisfies RouteDefinition<["post"]>

/**
* @see \App\Http\Controllers\Api\EgresosController::anular
 * @see app/Http/Controllers/Api/EgresosController.php:374
 * @route '/api/egresos/{egreso}/anular'
 */
anular7a3a7715a7b70cf03d1172aff9433328.url = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions) => {
    if (typeof args === 'string' || typeof args === 'number') {
        args = { egreso: args }
    }

            if (typeof args === 'object' && !Array.isArray(args) && 'id' in args) {
            args = { egreso: args.id }
        }
    
    if (Array.isArray(args)) {
        args = {
                    egreso: args[0],
                }
    }

    args = applyUrlDefaults(args)

    const parsedArgs = {
                        egreso: typeof args.egreso === 'object'
                ? args.egreso.id
                : args.egreso,
                }

    return anular7a3a7715a7b70cf03d1172aff9433328.definition.url
            .replace('{egreso}', parsedArgs.egreso.toString())
            .replace(/\/+$/, '') + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\EgresosController::anular
 * @see app/Http/Controllers/Api/EgresosController.php:374
 * @route '/api/egresos/{egreso}/anular'
 */
anular7a3a7715a7b70cf03d1172aff9433328.post = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: anular7a3a7715a7b70cf03d1172aff9433328.url(args, options),
    method: 'post',
})

    /**
* @see \App\Http\Controllers\Api\EgresosController::anular
 * @see app/Http/Controllers/Api/EgresosController.php:374
 * @route '/api/egresos/{egreso}/anular'
 */
    const anular7a3a7715a7b70cf03d1172aff9433328Form = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
        action: anular7a3a7715a7b70cf03d1172aff9433328.url(args, options),
        method: 'post',
    })

            /**
* @see \App\Http\Controllers\Api\EgresosController::anular
 * @see app/Http/Controllers/Api/EgresosController.php:374
 * @route '/api/egresos/{egreso}/anular'
 */
        anular7a3a7715a7b70cf03d1172aff9433328Form.post = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
            action: anular7a3a7715a7b70cf03d1172aff9433328.url(args, options),
            method: 'post',
        })
    
    anular7a3a7715a7b70cf03d1172aff9433328.form = anular7a3a7715a7b70cf03d1172aff9433328Form

export const anular = {
    '/api/app/egresos/{egreso}/anular': anularf1ab4bb2dbae01f62e211df99741c163,
    '/api/egresos/{egreso}/anular': anular7a3a7715a7b70cf03d1172aff9433328,
}

/**
* @see \App\Http\Controllers\Api\EgresosController::index
 * @see app/Http/Controllers/Api/EgresosController.php:24
 * @route '/api/egresos'
 */
export const index = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: index.url(options),
    method: 'get',
})

index.definition = {
    methods: ["get","head"],
    url: '/api/egresos',
} satisfies RouteDefinition<["get","head"]>

/**
* @see \App\Http\Controllers\Api\EgresosController::index
 * @see app/Http/Controllers/Api/EgresosController.php:24
 * @route '/api/egresos'
 */
index.url = (options?: RouteQueryOptions) => {
    return index.definition.url + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\EgresosController::index
 * @see app/Http/Controllers/Api/EgresosController.php:24
 * @route '/api/egresos'
 */
index.get = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: index.url(options),
    method: 'get',
})
/**
* @see \App\Http\Controllers\Api\EgresosController::index
 * @see app/Http/Controllers/Api/EgresosController.php:24
 * @route '/api/egresos'
 */
index.head = (options?: RouteQueryOptions): RouteDefinition<'head'> => ({
    url: index.url(options),
    method: 'head',
})

    /**
* @see \App\Http\Controllers\Api\EgresosController::index
 * @see app/Http/Controllers/Api/EgresosController.php:24
 * @route '/api/egresos'
 */
    const indexForm = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
        action: index.url(options),
        method: 'get',
    })

            /**
* @see \App\Http\Controllers\Api\EgresosController::index
 * @see app/Http/Controllers/Api/EgresosController.php:24
 * @route '/api/egresos'
 */
        indexForm.get = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: index.url(options),
            method: 'get',
        })
            /**
* @see \App\Http\Controllers\Api\EgresosController::index
 * @see app/Http/Controllers/Api/EgresosController.php:24
 * @route '/api/egresos'
 */
        indexForm.head = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: index.url({
                        [options?.mergeQuery ? 'mergeQuery' : 'query']: {
                            _method: 'HEAD',
                            ...(options?.query ?? options?.mergeQuery ?? {}),
                        }
                    }),
            method: 'get',
        })
    
    index.form = indexForm
/**
* @see \App\Http\Controllers\Api\EgresosController::show
 * @see app/Http/Controllers/Api/EgresosController.php:355
 * @route '/api/egresos/{egreso}'
 */
export const show = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: show.url(args, options),
    method: 'get',
})

show.definition = {
    methods: ["get","head"],
    url: '/api/egresos/{egreso}',
} satisfies RouteDefinition<["get","head"]>

/**
* @see \App\Http\Controllers\Api\EgresosController::show
 * @see app/Http/Controllers/Api/EgresosController.php:355
 * @route '/api/egresos/{egreso}'
 */
show.url = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions) => {
    if (typeof args === 'string' || typeof args === 'number') {
        args = { egreso: args }
    }

            if (typeof args === 'object' && !Array.isArray(args) && 'id' in args) {
            args = { egreso: args.id }
        }
    
    if (Array.isArray(args)) {
        args = {
                    egreso: args[0],
                }
    }

    args = applyUrlDefaults(args)

    const parsedArgs = {
                        egreso: typeof args.egreso === 'object'
                ? args.egreso.id
                : args.egreso,
                }

    return show.definition.url
            .replace('{egreso}', parsedArgs.egreso.toString())
            .replace(/\/+$/, '') + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\EgresosController::show
 * @see app/Http/Controllers/Api/EgresosController.php:355
 * @route '/api/egresos/{egreso}'
 */
show.get = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: show.url(args, options),
    method: 'get',
})
/**
* @see \App\Http\Controllers\Api\EgresosController::show
 * @see app/Http/Controllers/Api/EgresosController.php:355
 * @route '/api/egresos/{egreso}'
 */
show.head = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'head'> => ({
    url: show.url(args, options),
    method: 'head',
})

    /**
* @see \App\Http\Controllers\Api\EgresosController::show
 * @see app/Http/Controllers/Api/EgresosController.php:355
 * @route '/api/egresos/{egreso}'
 */
    const showForm = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
        action: show.url(args, options),
        method: 'get',
    })

            /**
* @see \App\Http\Controllers\Api\EgresosController::show
 * @see app/Http/Controllers/Api/EgresosController.php:355
 * @route '/api/egresos/{egreso}'
 */
        showForm.get = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: show.url(args, options),
            method: 'get',
        })
            /**
* @see \App\Http\Controllers\Api\EgresosController::show
 * @see app/Http/Controllers/Api/EgresosController.php:355
 * @route '/api/egresos/{egreso}'
 */
        showForm.head = (args: { egreso: number | { id: number } } | [egreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: show.url(args, {
                        [options?.mergeQuery ? 'mergeQuery' : 'query']: {
                            _method: 'HEAD',
                            ...(options?.query ?? options?.mergeQuery ?? {}),
                        }
                    }),
            method: 'get',
        })
    
    show.form = showForm
const EgresosController = { store, indexApp, showApp, anular, index, show }

export default EgresosController