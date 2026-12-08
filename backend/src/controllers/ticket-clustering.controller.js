import {
    rebuildTicketClusters,
    getTicketClusters,
    getTicketClusterTickets
} from '../services/ticket-clustering.service.js';


// ============================================================
// TICKET CLUSTERING CONTROLLER
// ============================================================

export const createTicketClusteringController = ({

    rebuildFn = rebuildTicketClusters,

    getClustersFn = getTicketClusters,

    getClusterTicketsFn = getTicketClusterTickets

} = {}) => {


    const context = (req) => ({

        organizationId: req.organization.id,

        role: req.organization.role

    });


    // ========================================================
    // 1. REBUILD CLUSTERS
    // ========================================================

    const rebuild = async (req, res, next) => {

        try {

            const result = await rebuildFn({

                ...context(req)

            });


            return res.status(200).json({

                success: true,

                message:
                    'Ticket clusters rebuilt successfully.',

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // 2. GET CLUSTERS
    // ========================================================

    const list = async (req, res, next) => {

        try {

            const result = await getClustersFn({

                ...context(req),

                page: req.query.page,

                limit: req.query.limit

            });


            return res.status(200).json({

                success: true,

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // 3. GET TICKETS INSIDE A CLUSTER
    // ========================================================

    const tickets = async (req, res, next) => {

        try {

            const result = await getClusterTicketsFn({

                ...context(req),

                clusterId: req.params.clusterId

            });


            return res.status(200).json({

                success: true,

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    return {

        rebuild,

        list,

        tickets

    };

};


export const ticketClusteringController =
    createTicketClusteringController();