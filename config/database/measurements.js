const crypto = require('crypto')
const { pg, pgWD } = require("../knex")
const { handleValidation} = require('../../validation/measurement/nowFluParamsValidation')
const { handleValidation: WDMeasurementValidation} = require('../../validation/measurement/newMeasurementWDValidation')

const getNowMeasurementsFlu = async (options) =>{
    
    let query = pg.table('measurements')

    let validation = await handleValidation(options)


    if(validation.error && validation.error.details.length > 0){
        return validation.error
    }
    
    let fields = [
        pg.raw('DISTINCT ON (measurements.station_prefix_id) measurements.station_prefix_id'),
        'station_prefixes.id', 'stations.name as station_name', 'date_hour','station_prefixes.prefix','value','read_value','stations.latitude','stations.longitude','station_owners.name as station_owner', 'cities.id as city_id','cities.name as city', 'cities.cod_ibge as cod_ibge', 'ugrhis.id as ugrhi_id', 'ugrhis.name as ugrhi', 'subugrhis.id as subugrhi_id', 'subugrhis.name as subugrhi', 'station_prefixes.measurement_gap', 'station_prefixes.net_group', 'station_prefixes.public'
    ]

    if(options.references && options.references.length > 0){
        options.references.forEach(reference=>{
            fields.push(pg.raw(`values->>'${reference}' as ${reference}`))
        })

        if(options.with_all_ref){
            options.references.forEach(reference=>{
                query.whereRaw(`values->>'${reference}' != ''`)
            })
        }
        if(options.with_one_ref){
            query.whereRaw(`(${options.references.map(x=>`values->>'${x}' != ''`).join(' or ')})`)
        }
    }

    

    query.select(fields)

    query.join('station_prefixes', 'station_prefixes.id', 'measurements.station_prefix_id')
    query.join('stations', 'stations.id', 'station_prefixes.station_id')
    query.join('cities', 'cities.id', 'stations.city_id')
    query.join('ugrhis', 'ugrhis.id', 'stations.ugrhi_id')
    query.join('subugrhis', 'subugrhis.id', 'stations.subugrhi_id')
    query.join('station_owners', 'station_owners.id', 'station_prefixes.station_owner_id')
    query.joinRaw("join parameters p on p.parameterizable_id = station_prefixes.id and p.parameterizable_type = 'StationPrefix' and p.parameter_type_id = 2")

    query.whereRaw(`station_prefixes.station_type_id = 1`)
    query.whereRaw("date_hour >= now() - interval '3 hours'")
    query.whereRaw("public = true")

    query.orderByRaw('measurements.station_prefix_id, measurements.date_hour desc')

    console.log(query.toSQL());

    return query
    
}

const newMeasurementWD = async (options) =>{
    let validation = await WDMeasurementValidation(options)

    let query = pgWD.table('measurements')

    if(validation.error && validation.error.details.length > 0){
        return validation.error
    }

    try{
        await query.insert(options).returning('*');

        console.log('Medição cadastrada')
        return {message: 'Alerta criado com sucesso', status:200}

    } catch (e){
        console.log('Erro ao criar medição webservicedata', e)
        return {message: 'Erro ao criar medição', error: e.detail, status:500}
    }

}

//cria medições brutas via webservice a partir do token da estação
//chuva é salva no prefixo pluviométrico (value) e nivel no fluviométrico (read_value)
const newMeasurement = async (options) =>{
    //o token salvo em stations.token_identity é o sha256 do token enviado pela estação
    let token_identity = crypto.createHash('sha256').update(options.id).digest('hex')

    let station = await pg.table('stations').select('id').where({token_identity}).first()

    if(!station){
        return {message: 'Estação não encontrada para o identificador informado', status:404}
    }

    //tipo do prefixo (1: fluviométrico, 2: pluviométrico) -> campo da medição e valor recebido
    let fields = [
        {station_type_id: 2, field: 'value', value: options.chuva, param: 'chuva'},
        {station_type_id: 1, field: 'read_value', value: options.nivel, param: 'nivel'}
    ].filter(x=>x.value !== undefined)

    let prefixes = await pg.table('station_prefixes').select('id', 'station_type_id')
        .where({station_id: station.id})
        .whereIn('station_type_id', fields.map(x=>x.station_type_id))

    let measurements = []

    for(let item of fields){
        let found = prefixes.filter(x=>x.station_type_id == item.station_type_id)

        if(found.length === 0){
            return {message: `Estação não possui posto para o campo "${item.param}"`, status:400}
        }
        if(found.length > 1){
            return {message: `Estação possui mais de um posto para o campo "${item.param}"`, status:409}
        }

        measurements.push({
            station_prefix_id: found[0].id,
            date_hour: options.data,
            [item.field]: item.value,
            battery_voltage: options.bateria ?? null,
            measurement_classification_type_id: 3, //BRUTO
            transmission_type_id: 4, //WEBSERVICE
            information_origin: 'WS-SIBH-API'
        })
    }

    try{
        //se já existir medição do posto nesta data (webservice), atualiza os valores em vez de falhar
        //COALESCE evita que o valor de um campo não enviado apague o existente
        let response = await pg.table('measurements').insert(measurements)
            .onConflict(['date_hour', 'station_prefix_id', 'transmission_type_id'])
            .merge({
                value: pg.raw('COALESCE(EXCLUDED.value, measurements.value)'),
                read_value: pg.raw('COALESCE(EXCLUDED.read_value, measurements.read_value)'),
                battery_voltage: pg.raw('COALESCE(EXCLUDED.battery_voltage, measurements.battery_voltage)'),
                updated_at: pg.fn.now()
            })
            .returning('*');

        return {message: 'Medição cadastrada com sucesso', measurements: response, status:200}

    } catch (e){
        console.log('Erro ao criar medição', e)
        return {message: 'Erro ao criar medição', error: e.detail, status:500}
    }
}

const updateMeasurementFields = async (measurement_id, obj) =>{
    return await pg.table('measurements').where({id: measurement_id}).update(obj).returning('*');
}

const updateMeasurementsFields = async (measurement_ids, obj) =>{    
    return await pg.table('measurements').whereIn('id',measurement_ids).update(obj).returning('id');
}

module.exports = {
    getNowMeasurementsFlu,
    newMeasurementWD,
    newMeasurement,
    updateMeasurementFields,
    updateMeasurementsFields
}